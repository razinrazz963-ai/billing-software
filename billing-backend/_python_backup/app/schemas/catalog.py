from decimal import Decimal

from pydantic import BaseModel, Field

from app.schemas.common import ORM, MoneyIn, RateIn


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    parent_id: int | None = None


class CategoryUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=150)
    parent_id: int | None = None
    is_active: bool | None = None


class CategoryOut(ORM):
    id: int
    name: str
    parent_id: int | None
    is_active: bool


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sku: str = Field(min_length=1, max_length=64)
    barcode: str | None = Field(None, max_length=64)
    category_id: int | None = None
    description: str | None = None
    unit: str = Field("pcs", min_length=1, max_length=20)
    price: MoneyIn
    cost_price: MoneyIn | None = None
    tax_rate: RateIn | None = Field(None, description="Defaults to business default_tax_rate")
    track_inventory: bool = True
    allow_fractional_qty: bool = False


class ProductUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    sku: str | None = Field(None, min_length=1, max_length=64)
    barcode: str | None = Field(None, max_length=64)
    category_id: int | None = None
    description: str | None = None
    unit: str | None = Field(None, min_length=1, max_length=20)
    price: MoneyIn | None = None
    cost_price: MoneyIn | None = None
    tax_rate: RateIn | None = None
    track_inventory: bool | None = None
    allow_fractional_qty: bool | None = None
    is_active: bool | None = None


class ProductOut(ORM):
    id: int
    name: str
    sku: str
    barcode: str | None
    category_id: int | None
    description: str | None
    unit: str
    price: Decimal
    cost_price: Decimal | None
    tax_rate: Decimal
    track_inventory: bool
    allow_fractional_qty: bool
    is_active: bool
