from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, or_, select

from app.core.deps import Ctx, require_module
from app.core.exceptions import conflict, not_found
from app.core.features import Module
from app.models import Customer
from app.schemas.common import Page
from app.schemas.customer import CustomerIn, CustomerOut, CustomerUpdate
from app.services import audit

router = APIRouter(prefix="/customers", tags=["customers"])
cust_user = require_module(Module.CUSTOMERS)


def _get(ctx: Ctx, customer_id: int) -> Customer:
    c = ctx.db.scalar(select(Customer).where(Customer.id == customer_id, Customer.business_id == ctx.business_id))
    if c is None:
        raise not_found("Customer")
    return c


def _phone_free(ctx: Ctx, phone: str | None, exclude_id: int | None = None) -> None:
    if not phone:
        return
    q = select(Customer.id).where(Customer.business_id == ctx.business_id, Customer.phone == phone)
    if exclude_id:
        q = q.where(Customer.id != exclude_id)
    if ctx.db.scalar(q):
        raise conflict("phone_exists", "A customer with this phone already exists")


@router.get("", response_model=Page[CustomerOut])
def list_customers(
    ctx: Ctx = Depends(cust_user), q: str | None = None,
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
):
    conds = [Customer.business_id == ctx.business_id]
    if q:
        like = f"%{q}%"
        conds.append(or_(Customer.name.ilike(like), Customer.phone.ilike(like), Customer.email.ilike(like)))
    total = ctx.db.scalar(select(func.count(Customer.id)).where(*conds))
    items = ctx.db.scalars(select(Customer).where(*conds).order_by(Customer.name).limit(limit).offset(offset)).all()
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.get("/{customer_id}", response_model=CustomerOut)
def get_customer(customer_id: int, ctx: Ctx = Depends(cust_user)):
    return _get(ctx, customer_id)


@router.post("", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
def create_customer(data: CustomerIn, ctx: Ctx = Depends(cust_user)):
    _phone_free(ctx, data.phone)
    c = Customer(business_id=ctx.business_id, **data.model_dump())
    ctx.db.add(c)
    ctx.db.flush()
    audit.record(ctx.db, ctx.user, "customer.created", "customer", c.id)
    ctx.db.commit()
    return c


@router.patch("/{customer_id}", response_model=CustomerOut)
def update_customer(customer_id: int, data: CustomerUpdate, ctx: Ctx = Depends(cust_user)):
    c = _get(ctx, customer_id)
    changes = data.model_dump(exclude_unset=True)
    _phone_free(ctx, changes.get("phone"), exclude_id=c.id)
    for k, v in changes.items():
        if v is not None or k not in ("name", "is_active"):
            setattr(c, k, v)
    audit.record(ctx.db, ctx.user, "customer.updated", "customer", c.id, {"fields": sorted(changes)})
    ctx.db.commit()
    return c
