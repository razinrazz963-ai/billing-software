from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import bad_request
from app.models import Product, StockLevel, StockMovement, User


def lock_stock_level(db: Session, business_id: int, branch_id: int, product_id: int) -> StockLevel:
    """Fetches the stock row with a row-level lock (SELECT ... FOR UPDATE), creating it if absent."""
    level = db.scalar(
        select(StockLevel)
        .where(StockLevel.branch_id == branch_id, StockLevel.product_id == product_id)
        .with_for_update()
    )
    if level is None:
        level = StockLevel(business_id=business_id, branch_id=branch_id, product_id=product_id, quantity=Decimal("0"))
        db.add(level)
        db.flush()
    return level


def apply_movement(
    db: Session,
    *,
    business_id: int,
    branch_id: int,
    product: Product,
    change: Decimal,
    movement_type: str,
    user: User | None,
    allow_negative: bool,
    reference_type: str | None = None,
    reference_id: int | None = None,
    note: str | None = None,
) -> StockLevel:
    level = lock_stock_level(db, business_id, branch_id, product.id)
    new_qty = level.quantity + change
    if new_qty < 0 and not allow_negative:
        raise bad_request(
            "insufficient_stock",
            f"Insufficient stock for '{product.name}' (available {level.quantity.normalize():f}, requested {(-change).normalize():f})",
        )
    level.quantity = new_qty
    db.add(
        StockMovement(
            business_id=business_id, branch_id=branch_id, product_id=product.id, movement_type=movement_type,
            quantity_change=change, quantity_after=new_qty, reference_type=reference_type,
            reference_id=reference_id, note=note, created_by=user.id if user else None,
        )
    )
    return level
