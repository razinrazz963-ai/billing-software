"""Sales reports. Day boundaries follow the business timezone."""

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from app.core.deps import Ctx
from app.core.exceptions import bad_request
from app.core.money import ZERO
from app.models import Invoice, InvoiceItem, Payment
from app.models.billing import InvoiceStatus

MAX_RANGE_DAYS = 366


def _utc_range(tz: ZoneInfo, d_from: date, d_to: date) -> tuple[datetime, datetime]:
    if d_to < d_from:
        raise bad_request("invalid_range", "date_to must be on or after date_from")
    if (d_to - d_from).days > MAX_RANGE_DAYS:
        raise bad_request("invalid_range", f"Range cannot exceed {MAX_RANGE_DAYS} days")
    start = datetime.combine(d_from, time.min, tzinfo=tz).astimezone(timezone.utc)
    end = datetime.combine(d_to + timedelta(days=1), time.min, tzinfo=tz).astimezone(timezone.utc)
    return start, end


def _bucket_start(d: date, period: str) -> date:
    if period == "weekly":
        return d - timedelta(days=d.weekday())
    if period == "monthly":
        return d.replace(day=1)
    return d


def _empty(d: date) -> dict:
    return {"period_start": d, "invoice_count": 0, "gross_total": ZERO, "discount_total": ZERO,
            "tax_total": ZERO, "grand_total": ZERO}


def sales_report(ctx: Ctx, period: str, d_from: date, d_to: date, branch_id: int | None) -> dict:
    tz = ZoneInfo(ctx.settings.timezone)
    start, end = _utc_range(tz, d_from, d_to)
    branch_cond = ctx.branch_filter(Invoice.branch_id, branch_id)
    base = [Invoice.business_id == ctx.business_id, branch_cond, Invoice.created_at >= start, Invoice.created_at < end]

    rows = ctx.db.execute(
        select(Invoice.created_at, Invoice.gross_total, Invoice.discount_total, Invoice.tax_total, Invoice.grand_total)
        .where(*base, Invoice.status == InvoiceStatus.COMPLETED)
    ).all()
    buckets: dict[date, dict] = {}
    totals = _empty(d_from)
    for created, gross, disc, tax, grand in rows:
        if created.tzinfo is None:  # SQLite returns naive UTC
            created = created.replace(tzinfo=timezone.utc)
        key = _bucket_start(created.astimezone(tz).date(), period)
        b = buckets.setdefault(key, _empty(key))
        for tgt in (b, totals):
            tgt["invoice_count"] += 1
            tgt["gross_total"] += gross
            tgt["discount_total"] += disc
            tgt["tax_total"] += tax
            tgt["grand_total"] += grand

    cancelled = ctx.db.scalar(select(func.count(Invoice.id)).where(*base, Invoice.status == InvoiceStatus.CANCELLED))

    pay_rows = ctx.db.execute(
        select(Payment.method, func.coalesce(func.sum(Payment.amount), 0))
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .where(Payment.business_id == ctx.business_id, ctx.branch_filter(Payment.branch_id, branch_id),
               Payment.created_at >= start, Payment.created_at < end, Invoice.status == InvoiceStatus.COMPLETED)
        .group_by(Payment.method)
    ).all()

    return {
        "period": period, "date_from": d_from, "date_to": d_to, "currency": ctx.settings.currency,
        "buckets": [buckets[k] for k in sorted(buckets)], "totals": totals,
        "payments_by_method": {m: Decimal(str(v)) for m, v in pay_rows},
        "cancelled_count": cancelled or 0,
    }


def top_products(ctx: Ctx, d_from: date, d_to: date, branch_id: int | None, limit: int) -> list[dict]:
    tz = ZoneInfo(ctx.settings.timezone)
    start, end = _utc_range(tz, d_from, d_to)
    qty = func.sum(InvoiceItem.quantity)
    revenue = func.sum(InvoiceItem.line_total)
    rows = ctx.db.execute(
        select(InvoiceItem.product_id, InvoiceItem.product_name, InvoiceItem.sku, qty, revenue)
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .where(Invoice.business_id == ctx.business_id, ctx.branch_filter(Invoice.branch_id, branch_id),
               Invoice.created_at >= start, Invoice.created_at < end, Invoice.status == InvoiceStatus.COMPLETED)
        .group_by(InvoiceItem.product_id, InvoiceItem.product_name, InvoiceItem.sku)
        .order_by(revenue.desc())
        .limit(limit)
    ).all()
    return [
        {"product_id": pid, "product_name": n, "sku": s, "quantity": Decimal(str(q)), "revenue": Decimal(str(r))}
        for pid, n, s, q, r in rows
    ]
