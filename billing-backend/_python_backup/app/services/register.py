from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core.deps import Ctx
from app.core.exceptions import bad_request, conflict, forbidden, not_found
from app.core.money import ZERO
from app.models import Counter, Invoice, Payment, RegisterSession
from app.models.base import utcnow
from app.models.billing import InvoiceStatus, RegisterStatus
from app.models.user import Role
from app.services import audit


def get_session(ctx: Ctx, session_id: int, for_update: bool = False) -> RegisterSession:
    q = select(RegisterSession).where(
        RegisterSession.id == session_id,
        RegisterSession.business_id == ctx.business_id,
        ctx.branch_filter(RegisterSession.branch_id, None),
    )
    if for_update:
        q = q.with_for_update()
    s = ctx.db.scalar(q)
    if s is None:
        raise not_found("Register session")
    return s


def open_session(ctx: Ctx, counter_id: int, opening_cash: Decimal, notes: str | None) -> RegisterSession:
    db = ctx.db
    counter = db.scalar(select(Counter).where(Counter.id == counter_id, Counter.business_id == ctx.business_id))
    if counter is None:
        raise not_found("Counter")
    ctx.get_branch(counter.branch_id)  # enforces branch access
    if not counter.is_active:
        raise bad_request("invalid_counter", "Counter is inactive")
    existing = db.scalar(
        select(RegisterSession).where(RegisterSession.counter_id == counter.id, RegisterSession.status == RegisterStatus.OPEN)
    )
    if existing:
        raise conflict("register_already_open", f"Counter already has open session {existing.id}")
    s = RegisterSession(
        business_id=ctx.business_id, branch_id=counter.branch_id, counter_id=counter.id,
        opened_by=ctx.user.id, opening_cash=opening_cash, notes=notes,
    )
    db.add(s)
    try:
        db.flush()
        audit.record(db, ctx.user, "register.opened", "register_session", s.id,
                     {"opening_cash": str(opening_cash)}, branch_id=s.branch_id)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict("register_already_open", "Counter already has an open session")
    return s


def summarize(ctx: Ctx, s: RegisterSession) -> dict:
    db = ctx.db
    by_method_rows = db.execute(
        select(Payment.method, func.coalesce(func.sum(Payment.amount), 0))
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .where(Payment.register_session_id == s.id, Invoice.status == InvoiceStatus.COMPLETED)
        .group_by(Payment.method)
    ).all()
    by_method = {m: Decimal(str(v)) for m, v in by_method_rows}
    inv_count, sales_total, change = db.execute(
        select(
            func.count(Invoice.id),
            func.coalesce(func.sum(Invoice.grand_total), 0),
            func.coalesce(func.sum(Invoice.change_due), 0),
        ).where(Invoice.register_session_id == s.id, Invoice.status == InvoiceStatus.COMPLETED)
    ).one()
    expected = s.opening_cash + by_method.get("cash", ZERO)
    return {
        "session": s,
        "invoice_count": inv_count,
        "sales_total": Decimal(str(sales_total)),
        "payments_by_method": by_method,
        "cash_change_given": Decimal(str(change)),
        "expected_cash": expected,
    }


def close_session(ctx: Ctx, session_id: int, counted_cash: Decimal, notes: str | None) -> dict:
    db = ctx.db
    try:
        s = get_session(ctx, session_id, for_update=True)
        if s.status != RegisterStatus.OPEN:
            raise bad_request("register_closed", "Session is already closed")
        if ctx.role == Role.CASHIER and s.opened_by != ctx.user.id:
            raise forbidden("Cashiers can only close sessions they opened")
        summary = summarize(ctx, s)
        s.status = RegisterStatus.CLOSED
        s.closed_by = ctx.user.id
        s.closed_at = utcnow()
        s.counted_cash = counted_cash
        s.expected_cash = summary["expected_cash"]
        s.cash_difference = counted_cash - summary["expected_cash"]
        if notes:
            s.notes = f"{s.notes}\n{notes}" if s.notes else notes
        audit.record(db, ctx.user, "register.closed", "register_session", s.id,
                     {"counted_cash": str(counted_cash), "expected_cash": str(s.expected_cash),
                      "difference": str(s.cash_difference)}, branch_id=s.branch_id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return summarize(ctx, s)
