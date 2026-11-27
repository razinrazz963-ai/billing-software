from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, Query, Response, status
from sqlalchemy import func, select

from app.core.deps import Ctx, any_business_user, management
from app.models import Invoice
from app.schemas.billing import (
    AddPaymentIn, CancelIn, CheckoutIn, InvoiceOut, InvoiceSummaryOut, QuoteIn, QuoteLineOut, QuoteOut,
)
from app.schemas.common import Page
from app.services import billing

router = APIRouter(tags=["billing"])

IdemKey = Header(
    ..., alias="Idempotency-Key", min_length=8, max_length=100,
    description="Client-generated unique key (e.g. UUID v4) per checkout attempt. Retries must reuse it.",
)


@router.post("/billing/quote", response_model=QuoteOut)
def quote(data: QuoteIn, ctx: Ctx = Depends(any_business_user)):
    """Server-side price calculation for a cart, without saving anything."""
    totals, _ = billing.price_cart(ctx, data)
    s = ctx.settings
    return QuoteOut(
        currency=s.currency, prices_include_tax=s.prices_include_tax, tax_label=s.tax_label,
        lines=[QuoteLineOut(**vars(line)) for line in totals.lines],
        gross_total=totals.gross_total, discount_total=totals.discount_total,
        invoice_discount=totals.invoice_discount, taxable_total=totals.taxable_total,
        tax_total=totals.tax_total, round_off=totals.round_off, grand_total=totals.grand_total,
    )


@router.post("/billing/checkout", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
def checkout(data: CheckoutIn, response: Response, idempotency_key: str = IdemKey,
             ctx: Ctx = Depends(any_business_user)):
    """Atomically creates the invoice, records payments and deducts stock.
    A replay with the same Idempotency-Key and body returns the original invoice with HTTP 200."""
    invoice, created = billing.checkout(ctx, data, idempotency_key)
    if not created:
        response.status_code = status.HTTP_200_OK
        response.headers["Idempotent-Replay"] = "true"
    return invoice


@router.get("/invoices", response_model=Page[InvoiceSummaryOut])
def list_invoices(
    ctx: Ctx = Depends(any_business_user), branch_id: int | None = None, customer_id: int | None = None,
    status_: str | None = Query(None, alias="status"), payment_status: str | None = None,
    invoice_number: str | None = None, date_from: date | None = None, date_to: date | None = None,
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
):
    tz = ZoneInfo(ctx.settings.timezone)
    conds = [Invoice.business_id == ctx.business_id, ctx.branch_filter(Invoice.branch_id, branch_id)]
    if customer_id is not None:
        conds.append(Invoice.customer_id == customer_id)
    if status_:
        conds.append(Invoice.status == status_)
    if payment_status:
        conds.append(Invoice.payment_status == payment_status)
    if invoice_number:
        conds.append(Invoice.invoice_number == invoice_number)
    if date_from:
        conds.append(Invoice.created_at >= datetime.combine(date_from, time.min, tzinfo=tz).astimezone(timezone.utc))
    if date_to:
        end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz).astimezone(timezone.utc)
        conds.append(Invoice.created_at < end)
    total = ctx.db.scalar(select(func.count(Invoice.id)).where(*conds))
    items = ctx.db.scalars(select(Invoice).where(*conds).order_by(Invoice.id.desc()).limit(limit).offset(offset)).all()
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.get("/invoices/{invoice_id}", response_model=InvoiceOut)
def get_invoice(invoice_id: int, ctx: Ctx = Depends(any_business_user)):
    return billing.get_invoice(ctx, invoice_id)


@router.post("/invoices/{invoice_id}/payments", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
def add_payment(invoice_id: int, data: AddPaymentIn, ctx: Ctx = Depends(any_business_user)):
    """Record an additional payment against an invoice's outstanding balance."""
    return billing.add_payment(ctx, invoice_id, data)


@router.post("/invoices/{invoice_id}/cancel", response_model=InvoiceOut)
def cancel_invoice(invoice_id: int, data: CancelIn, ctx: Ctx = Depends(management)):
    """Void an invoice. The record is kept with status 'cancelled' and tracked stock is restored."""
    return billing.cancel_invoice(ctx, invoice_id, data.reason)
