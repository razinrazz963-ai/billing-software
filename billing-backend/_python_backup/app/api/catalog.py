from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, or_, select

from app.core.deps import Ctx, any_business_user, management
from app.core.exceptions import bad_request, conflict, not_found
from app.models import Category, Product
from app.schemas.catalog import CategoryIn, CategoryOut, CategoryUpdate, ProductIn, ProductOut, ProductUpdate
from app.schemas.common import Page
from app.services import audit

router = APIRouter(tags=["catalog"])


def _category(ctx: Ctx, category_id: int) -> Category:
    c = ctx.db.scalar(select(Category).where(Category.id == category_id, Category.business_id == ctx.business_id))
    if c is None:
        raise not_found("Category")
    return c


def _product(ctx: Ctx, product_id: int) -> Product:
    p = ctx.db.scalar(select(Product).where(Product.id == product_id, Product.business_id == ctx.business_id))
    if p is None:
        raise not_found("Product")
    return p


# ---------- categories ----------
@router.get("/categories", response_model=list[CategoryOut])
def list_categories(ctx: Ctx = Depends(any_business_user), include_inactive: bool = False):
    q = select(Category).where(Category.business_id == ctx.business_id)
    if not include_inactive:
        q = q.where(Category.is_active.is_(True))
    return ctx.db.scalars(q.order_by(Category.name)).all()


@router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(data: CategoryIn, ctx: Ctx = Depends(management)):
    if data.parent_id is not None:
        _category(ctx, data.parent_id)
    if ctx.db.scalar(select(Category.id).where(Category.business_id == ctx.business_id, Category.name == data.name)):
        raise conflict("category_exists", "Category name already exists")
    c = Category(business_id=ctx.business_id, name=data.name, parent_id=data.parent_id)
    ctx.db.add(c)
    ctx.db.flush()
    audit.record(ctx.db, ctx.user, "category.created", "category", c.id, {"name": c.name})
    ctx.db.commit()
    return c


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, data: CategoryUpdate, ctx: Ctx = Depends(management)):
    c = _category(ctx, category_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("parent_id") is not None:
        if changes["parent_id"] == c.id:
            raise bad_request("invalid_parent", "Category cannot be its own parent")
        _category(ctx, changes["parent_id"])
    if changes.get("name") and changes["name"] != c.name:
        if ctx.db.scalar(select(Category.id).where(Category.business_id == ctx.business_id, Category.name == changes["name"])):
            raise conflict("category_exists", "Category name already exists")
    for k, v in changes.items():
        if v is not None or k == "parent_id":
            setattr(c, k, v)
    audit.record(ctx.db, ctx.user, "category.updated", "category", c.id, changes)
    ctx.db.commit()
    return c


# ---------- products ----------
def _check_unique(ctx: Ctx, sku: str | None, barcode: str | None, exclude_id: int | None = None) -> None:
    for field, val in (("sku", sku), ("barcode", barcode)):
        if not val:
            continue
        q = select(Product.id).where(Product.business_id == ctx.business_id, getattr(Product, field) == val)
        if exclude_id:
            q = q.where(Product.id != exclude_id)
        if ctx.db.scalar(q):
            raise conflict(f"{field}_exists", f"A product with this {field} already exists")


@router.get("/products", response_model=Page[ProductOut])
def list_products(
    ctx: Ctx = Depends(any_business_user), q: str | None = None, category_id: int | None = None,
    include_inactive: bool = False, limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0),
):
    conds = [Product.business_id == ctx.business_id]
    if not include_inactive:
        conds.append(Product.is_active.is_(True))
    if category_id is not None:
        conds.append(Product.category_id == category_id)
    if q:
        like = f"%{q}%"
        conds.append(or_(Product.name.ilike(like), Product.sku.ilike(like), Product.barcode == q))
    total = ctx.db.scalar(select(func.count(Product.id)).where(*conds))
    items = ctx.db.scalars(select(Product).where(*conds).order_by(Product.name).limit(limit).offset(offset)).all()
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.get("/products/lookup", response_model=ProductOut)
def lookup_product(code: str = Query(min_length=1, max_length=64), ctx: Ctx = Depends(any_business_user)):
    """Exact barcode match first, then SKU. Intended for scanner-driven billing."""
    for col in (Product.barcode, Product.sku):
        p = ctx.db.scalar(select(Product).where(Product.business_id == ctx.business_id, col == code, Product.is_active.is_(True)))
        if p:
            return p
    raise not_found("Product")


@router.get("/products/{product_id}", response_model=ProductOut)
def get_product(product_id: int, ctx: Ctx = Depends(any_business_user)):
    return _product(ctx, product_id)


@router.post("/products", response_model=ProductOut, status_code=status.HTTP_201_CREATED)
def create_product(data: ProductIn, ctx: Ctx = Depends(management)):
    if data.category_id is not None:
        _category(ctx, data.category_id)
    _check_unique(ctx, data.sku, data.barcode)
    values = data.model_dump()
    if values["tax_rate"] is None:
        values["tax_rate"] = ctx.settings.default_tax_rate
    p = Product(business_id=ctx.business_id, **values)
    ctx.db.add(p)
    ctx.db.flush()
    audit.record(ctx.db, ctx.user, "product.created", "product", p.id, {"sku": p.sku, "price": str(p.price)})
    ctx.db.commit()
    return p


@router.patch("/products/{product_id}", response_model=ProductOut)
def update_product(product_id: int, data: ProductUpdate, ctx: Ctx = Depends(management)):
    p = _product(ctx, product_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("category_id") is not None:
        _category(ctx, changes["category_id"])
    _check_unique(ctx, changes.get("sku"), changes.get("barcode"), exclude_id=p.id)
    nullable = {"category_id", "barcode", "description", "cost_price"}
    before = {k: str(getattr(p, k)) for k in changes}
    for k, v in changes.items():
        if v is not None or k in nullable:
            setattr(p, k, v)
    audit.record(ctx.db, ctx.user, "product.updated", "product", p.id,
                 {"before": before, "after": {k: str(v) for k, v in changes.items()}})
    ctx.db.commit()
    return p
