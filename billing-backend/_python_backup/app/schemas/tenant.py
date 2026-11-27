from datetime import datetime
from decimal import Decimal
from zoneinfo import available_timezones

from pydantic import BaseModel, Field, field_validator

from app.core.features import BusinessType, Module
from app.models.user import Role
from app.schemas.common import ORM, RateIn

_TZ = None


def _valid_tz(v: str) -> str:
    global _TZ
    if _TZ is None:
        _TZ = available_timezones()
    if v not in _TZ:
        raise ValueError("Unknown timezone")
    return v


class SettingsBase(BaseModel):
    currency: str | None = Field(None, pattern=r"^[A-Z]{3}$")
    currency_decimals: int | None = Field(None, ge=0, le=3)
    timezone: str | None = None
    tax_label: str | None = Field(None, max_length=20)
    tax_registration_no: str | None = Field(None, max_length=50)
    prices_include_tax: bool | None = None
    default_tax_rate: RateIn | None = None
    round_off_total: bool | None = None
    legal_name: str | None = Field(None, max_length=200)
    address: str | None = None
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=200)
    logo_url: str | None = Field(None, max_length=500)
    invoice_prefix: str | None = Field(None, min_length=1, max_length=20, pattern=r"^[A-Za-z0-9/_-]+$")
    invoice_footer: str | None = None
    payment_methods: list[str] | None = Field(None, min_length=1)
    allow_negative_stock: bool | None = None
    require_open_register: bool | None = None
    max_cashier_discount_percent: RateIn | None = None

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        return _valid_tz(v) if v is not None else v

    @field_validator("payment_methods")
    @classmethod
    def _pm(cls, v):
        if v is None:
            return v
        cleaned = []
        for m in v:
            m = m.strip().lower()
            if not m or len(m) > 30 or not m.replace("_", "").isalnum():
                raise ValueError("Payment method keys must be alphanumeric/underscore, max 30 chars")
            if m not in cleaned:
                cleaned.append(m)
        return cleaned


class SettingsUpdate(SettingsBase):
    pass


class SettingsOut(ORM):
    currency: str
    currency_decimals: int
    timezone: str
    tax_label: str
    tax_registration_no: str | None
    prices_include_tax: bool
    default_tax_rate: Decimal
    round_off_total: bool
    legal_name: str | None
    address: str | None
    phone: str | None
    email: str | None
    logo_url: str | None
    invoice_prefix: str
    invoice_footer: str | None
    payment_methods: list[str]
    allow_negative_stock: bool
    require_open_register: bool
    max_cashier_discount_percent: Decimal


class OwnerIn(BaseModel):
    email: str = Field(min_length=3, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=8, max_length=128)


class BranchIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    code: str = Field(min_length=1, max_length=20, pattern=r"^[A-Za-z0-9_-]+$")
    address: str | None = None
    phone: str | None = Field(None, max_length=30)


class BranchUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    address: str | None = None
    phone: str | None = Field(None, max_length=30)
    is_active: bool | None = None


class BranchOut(ORM):
    id: int
    business_id: int
    name: str
    code: str
    address: str | None
    phone: str | None
    is_active: bool


class CounterIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class CounterUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=100)
    is_active: bool | None = None


class CounterOut(ORM):
    id: int
    branch_id: int
    name: str
    is_active: bool


class BusinessCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    business_type: BusinessType
    enabled_modules: list[Module] | None = Field(None, description="Defaults to the business-type preset")
    settings: SettingsBase | None = None
    owner: OwnerIn
    first_branch: BranchIn


class BusinessUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    business_type: BusinessType | None = None
    is_active: bool | None = None


class ModulesUpdate(BaseModel):
    enabled_modules: list[Module]


class BusinessOut(ORM):
    id: int
    name: str
    business_type: str
    is_active: bool
    enabled_modules: list[str]
    created_at: datetime


class BusinessDetailOut(BusinessOut):
    settings: SettingsOut
    branches: list[BranchOut]


class StaffCreate(BaseModel):
    email: str = Field(min_length=3, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=8, max_length=128)
    role: Role
    branch_id: int | None = None


class StaffUpdate(BaseModel):
    full_name: str | None = Field(None, min_length=1, max_length=200)
    branch_id: int | None = None
    is_active: bool | None = None
    password: str | None = Field(None, min_length=8, max_length=128)


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    role: str
    business_id: int | None
    branch_id: int | None
    is_active: bool
    last_login_at: datetime | None
