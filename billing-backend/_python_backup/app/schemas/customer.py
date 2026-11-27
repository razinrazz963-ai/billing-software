from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import ORM


class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(None, max_length=30, pattern=r"^[0-9+\-\s()]{3,30}$")
    email: str | None = Field(None, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    address: str | None = None
    tax_id: str | None = Field(None, max_length=50)
    notes: str | None = None


class CustomerUpdate(CustomerIn):
    name: str | None = Field(None, min_length=1, max_length=200)
    is_active: bool | None = None


class CustomerOut(ORM):
    id: int
    name: str
    phone: str | None
    email: str | None
    address: str | None
    tax_id: str | None
    notes: str | None
    is_active: bool
    created_at: datetime
