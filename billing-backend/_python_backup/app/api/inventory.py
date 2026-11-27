from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, select

from app.core.deps import Ctx, require_module
from app.core.exceptions import bad_request, not_found
from app.core.features import Module
from app.models import Product, StockLevel, StockMovement
from app.models.user import Role
from app.schemas.common import Page
from app.schemas.inventory import StockAdjustIn, StockLevelOut, StockMovementOut
from app.services import audit
from app.services.inventory import apply_movement, lock_stock_level

router = APIRouter(prefix="/inventory", tags=["inventory"])

inv_reader = require_module(Module.INVENTORY)
inv_writer = require_module(Module.INVENTORY, Role.OWNER, Role.MANAGER)


def _level_out(level: StockLevel, p: Product) -> StockLevelOut:
    return StockLevelOut(
        branch_id=level.branch_id, product_id=p.id, product_name=p.name, sku=p.sku, unit=p.unit,
        quantity=level.quantity, reorder_level=level.reorder_level,
        is_low=level.reorder_level is not None and level.quantity <= level.reorder_level,
    )


@router.get("/stock", response_model=Page[StockLevelOut])
def list_stock(
    ctx: Ctx = Depends(inv_reader), branch_id: int | None = None, q: str | None = None, low_only: bool = False,
    limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
):
    branch = ctx.get_branch(branch_id)
    conds = [StockLevel.business_id == ctx.business_id, StockLevel.branch_id == branch.id]
    if q:
        conds.append(Product.name.ilike(f"%{q}%") | Product.sku.ilike(f"%{q}%"))
    if low_only:
        conds += [StockLevel.reorder_level.is_not(None), StockLevel.quantity <= StockLevel.reorder_level]
    base = select(StockLevel, Product).join(Product, Product.id == StockLevel.product_id).where(*conds)
    total = ctx.db.scalar(select(func.count()).select_from(base.subquery()))
    rows = ctx.db.execute(base.order_by(Product.name).limit(limit).offset(offset)).all()
    return Page(items=[_level_out(lv, p) for lv, p in rows], total=total, limit=limit, offset=offset)


@router.post("/adjustments", response_model=StockLevelOut, status_code=status.HTTP_201_CREATED)
def adjust_stock(data: StockAdjustIn, ctx: Ctx = Depends(inv_writer)):
    branch = ctx.get_branch(data.branch_id)
    p = ctx.db.scalar(select(Product).where(Product.id == data.product_id, Product.business_id == ctx.business_id))
    if p is None:
        raise not_found("Product")
    if not p.track_inventory:
        raise bad_request("not_tracked", "Inventory is not tracked for this product")
    if data.quantity == 0 and data.reorder_level is None:
        raise bad_request("invalid_quantity", "Quantity cannot be zero")
    if data.movement_type in ("opening", "purchase") and data.quantity <= 0:
        raise bad_request("invalid_quantity", f"{data.movement_type} quantity must be positive")
    if data.movement_type == "wastage" and data.quantity >= 0:
        raise bad_request("invalid_quantity", "wastage quantity must be negative")
    if not p.allow_fractional_qty and data.quantity != data.quantity.to_integral_value():
        raise bad_request("fractional_quantity", "This product uses whole units")
    try:
        if data.quantity != 0:
            level = apply_movement(
                ctx.db, business_id=ctx.business_id, branch_id=branch.id, product=p, change=data.quantity,
                movement_type=data.movement_type, user=ctx.user, allow_negative=ctx.settings.allow_negative_stock,
                reference_type="manual", note=data.note,
            )
        else:
            level = lock_stock_level(ctx.db, ctx.business_id, branch.id, p.id)
        if data.reorder_level is not None:
            level.reorder_level = data.reorder_level
        audit.record(ctx.db, ctx.user, "stock.adjusted", "product", p.id,
                     {"type": data.movement_type, "quantity": str(data.quantity), "note": data.note}, branch_id=branch.id)
        ctx.db.commit()
    except Exception:
        ctx.db.rollback()
        raise
    return _level_out(level, p)


@router.get("/movements", response_model=Page[StockMovementOut])
def list_movements(
    ctx: Ctx = Depends(inv_reader), branch_id: int | None = None, product_id: int | None = None,
    limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
):
    conds = [StockMovement.business_id == ctx.business_id, ctx.branch_filter(StockMovement.branch_id, branch_id)]
    if product_id is not None:
        conds.append(StockMovement.product_id == product_id)
    total = ctx.db.scalar(select(func.count(StockMovement.id)).where(*conds))
    items = ctx.db.scalars(
        select(StockMovement).where(*conds).order_by(StockMovement.id.desc()).limit(limit).offset(offset)
    ).all()
    return Page(items=items, total=total, limit=limit, offset=offset)
