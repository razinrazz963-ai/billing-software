"""Checkout, payments and cancellation. Each public function is one atomic DB transaction."""

import hashlib
import json
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.deps import Ctx
from app.core.exceptions import bad_request, conflict, forbidden, not_found
from app.core.features import Module
from app.core.money import HUNDRED, ZERO
from app.models import (
    Branch, Counter, Customer, Invoice, InvoiceItem, InvoiceSequence, Payment, Product, RegisterSession,
)
from app.models.base import utcnow
from app.models.billing import InvoiceStatus, PaymentStatus, RegisterStatus
from app.models.inventory import MovementType
from app.models.user import Role
from app.schemas.billing import AddPaymentIn, CheckoutIn, QuoteIn
from app.services import audit
from app.services.inventory import apply_movement
from app.services.pricing import Discount, LineInput, Totals, calculate


def _to_discount(d) -> Discount | None:
    return Discount(type=d.type, value=d.value) if d else None


def _load_products(ctx: Ctx, product_ids: list[int]) -> dict[int, Product]:
    ids = set(product_ids)
    rows = ctx.db.scalars(
        select(Product).where(Product.business_id == ctx.business_id, Product.id.in_(ids), Product.is_active.is_(True))
    ).all()
    found = {p.id: p for p in rows}
    missing = ids - found.keys()
    if missing:
        raise bad_request("product_unavailable", f"Products not found or inactive: {sorted(missing)}")
    return found


def price_cart(ctx: Ctx, data: QuoteIn) -> tuple[Totals, dict[int, Product]]:
    s = ctx.settings
    has_discount = data.invoice_discount is not None or any(i.discount for i in data.items)
    if has_discount:
        ctx.require_module(Module.DISCOUNTS)
    products = _load_products(ctx, [i.product_id for i in data.items])
    lines = []
    for item in data.items:
        p = products[item.product_id]
        if not p.allow_fractional_qty and item.quantity != item.quantity.to_integral_value():
            raise bad_request("fractional_quantity", f"'{p.name}' must be sold in whole units")
        lines.append(
            LineInput(
                product_id=p.id, product_name=p.name, sku=p.sku, unit=p.unit, quantity=item.quantity,
                unit_price=p.price, tax_rate=p.tax_rate, discount=_to_discount(item.discount),
            )
        )
    totals = calculate(
        lines, prices_include_tax=s.prices_include_tax, decimals=s.currency_decimals,
        invoice_discount=_to_discount(data.invoice_discount), round_off_total=s.round_off_total,
    )
    if has_discount and ctx.role == Role.CASHIER and totals.gross_total > 0:
        pct = totals.discount_total * HUNDRED / totals.gross_total
        if pct > s.max_cashier_discount_percent:
            raise forbidden(
                f"Discount {pct:.2f}% exceeds cashier limit of {s.max_cashier_discount_percent.normalize():f}%",
                code="discount_limit_exceeded",
            )
    return totals, products


def _request_hash(data: CheckoutIn) -> str:
    raw = json.dumps(data.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def _find_by_key(db: Session, business_id: int, key: str) -> Invoice | None:
    return db.scalar(
        select(Invoice)
        .options(selectinload(Invoice.items), selectinload(Invoice.payments))
        .where(Invoice.business_id == business_id, Invoice.idempotency_key == key)
    )


def _resolve_register(ctx: Ctx, branch: Branch, counter_id: int | None) -> tuple[Counter | None, RegisterSession | None]:
    counter = session = None
    if counter_id is not None:
        counter = ctx.db.scalar(
            select(Counter).where(Counter.id == counter_id, Counter.branch_id == branch.id, Counter.business_id == ctx.business_id)
        )
        if counter is None or not counter.is_active:
            raise bad_request("invalid_counter", "Counter not found or inactive in this branch")
        session = ctx.db.scalar(
            select(RegisterSession).where(
                RegisterSession.counter_id == counter.id, RegisterSession.status == RegisterStatus.OPEN
            )
        )
    if ctx.settings.require_open_register and Module.REGISTER in (ctx.business.enabled_modules or []):
        if session is None:
            raise bad_request("register_not_open", "Open a register session on this counter before billing")
    return counter, session


def _validate_methods(ctx: Ctx, methods: list[str]) -> None:
    allowed = set(ctx.settings.payment_methods or [])
    bad = [m for m in methods if m not in allowed]
    if bad:
        raise bad_request("invalid_payment_method", f"Payment method(s) not enabled: {bad}")


def _next_invoice_number(db: Session, prefix: str, branch: Branch) -> str:
    seq = db.scalar(select(InvoiceSequence).where(InvoiceSequence.branch_id == branch.id).with_for_update())
    if seq is None:
        seq = InvoiceSequence(branch_id=branch.id, next_number=1)
        db.add(seq)
        db.flush()
    n = seq.next_number
    seq.next_number = n + 1
    return f"{prefix}-{branch.code}-{n:06d}"


def _payment_status(paid: Decimal, total: Decimal) -> str:
    if paid >= total:
        return PaymentStatus.PAID
    return PaymentStatus.PARTIAL if paid > 0 else PaymentStatus.UNPAID


def checkout(ctx: Ctx, data: CheckoutIn, idempotency_key: str) -> tuple[Invoice, bool]:
    """Returns (invoice, created). Replays with the same key return the original invoice."""
    db = ctx.db
    req_hash = _request_hash(data)
    existing = _find_by_key(db, ctx.business_id, idempotency_key)
    if existing is not None:
        if existing.request_hash != req_hash:
            raise conflict("idempotency_key_reused", "Idempotency-Key was already used with a different request")
        return existing, False

    s = ctx.settings
    branch = ctx.get_branch(data.branch_id)
    if not branch.is_active:
        raise bad_request("branch_inactive", "Branch is inactive")
    counter, session = _resolve_register(ctx, branch, data.counter_id)

    if data.customer_id is not None:
        ctx.require_module(Module.CUSTOMERS)
        cust = db.scalar(select(Customer).where(Customer.id == data.customer_id, Customer.business_id == ctx.business_id))
        if cust is None or not cust.is_active:
            raise bad_request("invalid_customer", "Customer not found")

    totals, products = price_cart(ctx, data)

    # ---- payments ----
    _validate_methods(ctx, [p.method for p in data.payments])
    tendered = sum((p.amount for p in data.payments), ZERO)
    cash_tendered = sum((p.amount for p in data.payments if p.method == "cash"), ZERO)
    change_due = ZERO
    applied = [(p.method, p.amount, p.reference) for p in data.payments]
    if tendered > totals.grand_total:
        change_due = tendered - totals.grand_total
        if change_due >= cash_tendered:
            raise bad_request("overpayment", "Payments exceed the total; only cash can be overpaid (change returned)")
        # deduct change from cash payments, last first, so payment rows hold applied amounts
        remaining = change_due
        for idx in range(len(applied) - 1, -1, -1):
            m, amt, ref = applied[idx]
            if m == "cash" and remaining > 0:
                take = min(amt, remaining)
                applied[idx] = (m, amt - take, ref)
                remaining -= take
        applied = [a for a in applied if a[1] > 0]
    amount_paid = min(tendered, totals.grand_total)
    balance = totals.grand_total - amount_paid
    if balance > 0 and data.customer_id is None:
        raise bad_request("customer_required", "A customer is required for unpaid or partially paid invoices")

    try:
        # ---- stock (locks rows in product-id order to avoid deadlocks) ----
        track_stock = Module.INVENTORY in (ctx.business.enabled_modules or [])
        qty_by_product: dict[int, Decimal] = {}
        for line in totals.lines:
            qty_by_product[line.product_id] = qty_by_product.get(line.product_id, ZERO) + line.quantity

        invoice = Invoice(
            business_id=ctx.business_id, branch_id=branch.id, counter_id=counter.id if counter else None,
            register_session_id=session.id if session else None, customer_id=data.customer_id,
            invoice_number="PENDING", status=InvoiceStatus.COMPLETED,
            payment_status=_payment_status(amount_paid, totals.grand_total),
            currency=s.currency, prices_include_tax=s.prices_include_tax, tax_label=s.tax_label,
            gross_total=totals.gross_total, discount_total=totals.discount_total,
            invoice_discount=totals.invoice_discount, taxable_total=totals.taxable_total,
            tax_total=totals.tax_total, round_off=totals.round_off, grand_total=totals.grand_total,
            amount_paid=amount_paid, change_due=change_due, balance_due=balance, notes=data.notes,
            idempotency_key=idempotency_key, request_hash=req_hash, created_by=ctx.user.id,
        )
        db.add(invoice)
        db.flush()

        if track_stock:
            for pid in sorted(qty_by_product):
                p = products[pid]
                if p.track_inventory:
                    apply_movement(
                        db, business_id=ctx.business_id, branch_id=branch.id, product=p,
                        change=-qty_by_product[pid], movement_type=MovementType.SALE, user=ctx.user,
                        allow_negative=s.allow_negative_stock, reference_type="invoice", reference_id=invoice.id,
                    )

        for line in totals.lines:
            db.add(InvoiceItem(
                invoice_id=invoice.id, business_id=ctx.business_id, product_id=line.product_id,
                product_name=line.product_name, sku=line.sku, unit=line.unit, quantity=line.quantity,
                unit_price=line.unit_price, gross_amount=line.gross_amount, line_discount=line.line_discount,
                invoice_discount_share=line.invoice_discount_share, taxable_amount=line.taxable_amount,
                tax_rate=line.tax_rate, tax_amount=line.tax_amount, line_total=line.line_total,
            ))
        for method, amt, ref in applied:
            db.add(Payment(
                invoice_id=invoice.id, business_id=ctx.business_id, branch_id=branch.id,
                register_session_id=session.id if session else None, method=method, amount=amt,
                reference=ref, created_by=ctx.user.id,
            ))

        # sequence lock taken last to keep the per-branch critical section short
        invoice.invoice_number = _next_invoice_number(db, s.invoice_prefix, branch)
        audit.record(db, ctx.user, "invoice.created", "invoice", invoice.id,
                     {"invoice_number": invoice.invoice_number, "grand_total": str(invoice.grand_total)},
                     branch_id=branch.id)
        db.commit()
    except IntegrityError:
        db.rollback()
        # concurrent request with the same idempotency key won the race
        existing = _find_by_key(db, ctx.business_id, idempotency_key)
        if existing is not None:
            if existing.request_hash != req_hash:
                raise conflict("idempotency_key_reused", "Idempotency-Key was already used with a different request")
            return existing, False
        raise
    except Exception:
        db.rollback()
        raise

    return get_invoice(ctx, invoice.id), True


def get_invoice(ctx: Ctx, invoice_id: int, for_update: bool = False) -> Invoice:
    q = (
        select(Invoice)
        .options(selectinload(Invoice.items), selectinload(Invoice.payments))
        .where(Invoice.id == invoice_id, Invoice.business_id == ctx.business_id)
        .where(ctx.branch_filter(Invoice.branch_id, None))
    )
    if for_update:
        q = q.with_for_update(of=Invoice)
    inv = ctx.db.scalar(q)
    if inv is None:
        raise not_found("Invoice")
    return inv


def add_payment(ctx: Ctx, invoice_id: int, data: AddPaymentIn) -> Invoice:
    db = ctx.db
    try:
        inv = get_invoice(ctx, invoice_id, for_update=True)
        if inv.status != InvoiceStatus.COMPLETED:
            raise bad_request("invalid_status", "Payments can only be added to completed invoices")
        if inv.balance_due <= 0:
            raise bad_request("already_paid", "Invoice is already fully paid")
        if data.amount > inv.balance_due:
            raise bad_request("overpayment", f"Amount exceeds balance due ({inv.balance_due})")
        _validate_methods(ctx, [data.method])
        branch = ctx.get_branch(inv.branch_id)
        _, session = _resolve_register(ctx, branch, data.counter_id)
        db.add(Payment(
            invoice_id=inv.id, business_id=ctx.business_id, branch_id=inv.branch_id,
            register_session_id=session.id if session else None, method=data.method, amount=data.amount,
            reference=data.reference, created_by=ctx.user.id,
        ))
        inv.amount_paid += data.amount
        inv.balance_due = inv.grand_total - inv.amount_paid
        inv.payment_status = _payment_status(inv.amount_paid, inv.grand_total)
        audit.record(db, ctx.user, "invoice.payment_added", "invoice", inv.id,
                     {"method": data.method, "amount": str(data.amount)}, branch_id=inv.branch_id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.expire_all()
    return get_invoice(ctx, invoice_id)


def cancel_invoice(ctx: Ctx, invoice_id: int, reason: str) -> Invoice:
    """Voids an invoice (never deletes it) and restores tracked stock."""
    db = ctx.db
    try:
        inv = get_invoice(ctx, invoice_id, for_update=True)
        if inv.status != InvoiceStatus.COMPLETED:
            raise bad_request("invalid_status", "Only completed invoices can be cancelled")
        if Module.INVENTORY in (ctx.business.enabled_modules or []):
            qty: dict[int, Decimal] = {}
            for it in inv.items:
                if it.product_id is not None:
                    qty[it.product_id] = qty.get(it.product_id, ZERO) + it.quantity
            products = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_(qty.keys()))).all()}
            for pid in sorted(qty):
                p = products.get(pid)
                if p is not None and p.track_inventory:
                    apply_movement(
                        db, business_id=ctx.business_id, branch_id=inv.branch_id, product=p, change=qty[pid],
                        movement_type=MovementType.CANCELLATION, user=ctx.user, allow_negative=True,
                        reference_type="invoice", reference_id=inv.id, note=reason,
                    )
        inv.status = InvoiceStatus.CANCELLED
        inv.cancelled_by = ctx.user.id
        inv.cancelled_at = utcnow()
        inv.cancel_reason = reason
        audit.record(db, ctx.user, "invoice.cancelled", "invoice", inv.id,
                     {"invoice_number": inv.invoice_number, "reason": reason}, branch_id=inv.branch_id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.expire_all()
    return get_invoice(ctx, invoice_id)
