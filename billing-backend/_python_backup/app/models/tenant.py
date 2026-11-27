from decimal import Decimal

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, Rate, TimestampMixin

DEFAULT_PAYMENT_METHODS = ["cash", "card", "upi"]


class Business(TimestampMixin, Base):
    __tablename__ = "businesses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    business_type: Mapped[str] = mapped_column(String(30))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    enabled_modules: Mapped[list] = mapped_column(JSON, default=list)

    settings: Mapped["BusinessSettings"] = relationship(back_populates="business", uselist=False, lazy="joined")
    branches: Mapped[list["Branch"]] = relationship(back_populates="business")


class BusinessSettings(TimestampMixin, Base):
    __tablename__ = "business_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), unique=True)

    # locale
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    currency_decimals: Mapped[int] = mapped_column(Integer, default=2)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")

    # tax
    tax_label: Mapped[str] = mapped_column(String(20), default="GST")
    tax_registration_no: Mapped[str | None] = mapped_column(String(50))
    prices_include_tax: Mapped[bool] = mapped_column(Boolean, default=False)
    default_tax_rate: Mapped[Decimal] = mapped_column(Rate, default=Decimal("0"))
    round_off_total: Mapped[bool] = mapped_column(Boolean, default=False)

    # branding / invoice format
    legal_name: Mapped[str | None] = mapped_column(String(200))
    address: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(String(30))
    email: Mapped[str | None] = mapped_column(String(200))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    invoice_prefix: Mapped[str] = mapped_column(String(20), default="INV")
    invoice_footer: Mapped[str | None] = mapped_column(Text)

    # operations
    payment_methods: Mapped[list] = mapped_column(JSON, default=lambda: list(DEFAULT_PAYMENT_METHODS))
    allow_negative_stock: Mapped[bool] = mapped_column(Boolean, default=False)
    require_open_register: Mapped[bool] = mapped_column(Boolean, default=True)
    max_cashier_discount_percent: Mapped[Decimal] = mapped_column(Rate, default=Decimal("10"))

    business: Mapped[Business] = relationship(back_populates="settings")


class Branch(TimestampMixin, Base):
    __tablename__ = "branches"
    __table_args__ = (UniqueConstraint("business_id", "code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    code: Mapped[str] = mapped_column(String(20))
    address: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(String(30))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    business: Mapped[Business] = relationship(back_populates="branches")
    counters: Mapped[list["Counter"]] = relationship(back_populates="branch")


class Counter(TimestampMixin, Base):
    """A billing counter / till within a branch."""

    __tablename__ = "counters"
    __table_args__ = (UniqueConstraint("branch_id", "name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id", ondelete="CASCADE"), index=True)
    branch_id: Mapped[int] = mapped_column(ForeignKey("branches.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    branch: Mapped[Branch] = relationship(back_populates="counters")
