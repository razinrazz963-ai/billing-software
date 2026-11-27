from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import ORM, MoneyIn, QtyIn


class DiscountIn(BaseModel):
    type: Literal["percent", "amount"]
    value: Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=4)]

    @model_validator(mode="after")
    def _pct(self):
        if self.type == "percent" and self.value > 100:
            raise ValueError("Percent discount cannot exceed 100")
        return self


class CartItemIn(BaseModel):
    product_id: int
    quantity: QtyIn
    discount: DiscountIn | None = None


class PaymentIn(BaseModel):
    method: str = Field(min_length=1, max_length=30)
    amount: Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=2)]
    reference: str | None = Field(None, max_length=100)


class QuoteIn(BaseModel):
    branch_id: int | None = None
    items: list[CartItemIn] = Field(min_length=1, max_length=500)
    invoice_discount: DiscountIn | None = None


class CheckoutIn(QuoteIn):
    counter_id: int | None = None
    customer_id: int | None = None
    payments: list[PaymentIn] = Field(default_factory=list, max_length=20)
    notes: str | None = Field(None, max_length=1000)


class AddPaymentIn(PaymentIn):
    counter_id: int | None = None


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class QuoteLineOut(BaseModel):
    product_id: int
    product_name: str
    sku: str
    unit: str
    quantity: Decimal
    unit_price: Decimal
    gross_amount: Decimal
    line_discount: Decimal
    invoice_discount_share: Decimal
    taxable_amount: Decimal
    tax_rate: Decimal
    tax_amount: Decimal
    line_total: Decimal


class QuoteOut(BaseModel):
    currency: str
    prices_include_tax: bool
    tax_label: str
    lines: list[QuoteLineOut]
    gross_total: Decimal
    discount_total: Decimal
    invoice_discount: Decimal
    taxable_total: Decimal
    tax_total: Decimal
    round_off: Decimal
    grand_total: Decimal


class InvoiceItemOut(ORM):
    id: int
    product_id: int | None
    product_name: str
    sku: str
    unit: str
    quantity: Decimal
    unit_price: Decimal
    gross_amount: Decimal
    line_discount: Decimal
    invoice_discount_share: Decimal
    taxable_amount: Decimal
    tax_rate: Decimal
    tax_amount: Decimal
    line_total: Decimal


class PaymentOut(ORM):
    id: int
    method: str
    amount: Decimal
    reference: str | None
    register_session_id: int | None
    created_by: int
    created_at: datetime


class InvoiceSummaryOut(ORM):
    id: int
    invoice_number: str
    branch_id: int
    counter_id: int | None
    customer_id: int | None
    status: str
    payment_status: str
    currency: str
    grand_total: Decimal
    amount_paid: Decimal
    balance_due: Decimal
    created_by: int
    created_at: datetime


class InvoiceOut(InvoiceSummaryOut):
    register_session_id: int | None
    prices_include_tax: bool
    tax_label: str
    gross_total: Decimal
    discount_total: Decimal
    invoice_discount: Decimal
    taxable_total: Decimal
    tax_total: Decimal
    round_off: Decimal
    change_due: Decimal
    notes: str | None
    cancelled_by: int | None
    cancelled_at: datetime | None
    cancel_reason: str | None
    items: list[InvoiceItemOut]
    payments: list[PaymentOut]


class RegisterOpenIn(BaseModel):
    counter_id: int
    opening_cash: MoneyIn
    notes: str | None = Field(None, max_length=500)


class RegisterCloseIn(BaseModel):
    counted_cash: MoneyIn
    notes: str | None = Field(None, max_length=500)


class RegisterOut(ORM):
    id: int
    branch_id: int
    counter_id: int
    status: str
    opened_by: int
    opened_at: datetime
    opening_cash: Decimal
    closed_by: int | None
    closed_at: datetime | None
    counted_cash: Decimal | None
    expected_cash: Decimal | None
    cash_difference: Decimal | None
    notes: str | None


class RegisterSummaryOut(BaseModel):
    session: RegisterOut
    invoice_count: int
    sales_total: Decimal
    payments_by_method: dict[str, Decimal]
    cash_change_given: Decimal
    expected_cash: Decimal


class SalesBucketOut(BaseModel):
    period_start: date
    invoice_count: int
    gross_total: Decimal
    discount_total: Decimal
    tax_total: Decimal
    grand_total: Decimal


class SalesReportOut(BaseModel):
    period: str
    date_from: date
    date_to: date
    currency: str
    buckets: list[SalesBucketOut]
    totals: SalesBucketOut
    payments_by_method: dict[str, Decimal]
    cancelled_count: int


class TopProductOut(BaseModel):
    product_id: int | None
    product_name: str
    sku: str
    quantity: Decimal
    revenue: Decimal
