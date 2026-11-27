from decimal import Decimal
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")

MoneyIn = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=2)]
QtyIn = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=3)]
SignedQtyIn = Annotated[Decimal, Field(max_digits=14, decimal_places=3)]
RateIn = Annotated[Decimal, Field(ge=0, le=100, max_digits=7, decimal_places=4)]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


class Message(BaseModel):
    message: str
