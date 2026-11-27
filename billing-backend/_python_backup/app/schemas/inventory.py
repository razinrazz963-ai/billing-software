from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import ORM, SignedQtyIn


class StockAdjustIn(BaseModel):
    branch_id: int | None = None
    product_id: int
    movement_type: Literal["opening", "purchase", "adjustment", "wastage"]
    quantity: SignedQtyIn = Field(description="Positive adds stock, negative removes. purchase/opening must be > 0, wastage < 0")
    note: str | None = Field(None, max_length=500)
    reorder_level: SignedQtyIn | None = None


class StockLevelOut(ORM):
    branch_id: int
    product_id: int
    product_name: str
    sku: str
    unit: str
    quantity: Decimal
    reorder_level: Decimal | None
    is_low: bool


class StockMovementOut(ORM):
    id: int
    branch_id: int
    product_id: int
    movement_type: str
    quantity_change: Decimal
    quantity_after: Decimal
    reference_type: str | None
    reference_id: int | None
    note: str | None
    created_by: int | None
    created_at: datetime
