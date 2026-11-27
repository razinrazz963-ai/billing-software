from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from app.core.deps import Ctx, owner_only, require_module
from app.core.features import Module
from app.models import AuditLog
from app.models.user import Role
from app.schemas.billing import SalesReportOut, TopProductOut
from app.schemas.common import ORM, Page
from app.services import reports

router = APIRouter(tags=["reports"])
report_user = require_module(Module.REPORTS, Role.OWNER, Role.MANAGER)


def _today(ctx: Ctx) -> date:
    return datetime.now(ZoneInfo(ctx.settings.timezone)).date()


@router.get("/reports/sales", response_model=SalesReportOut)
def sales(
    ctx: Ctx = Depends(report_user), period: Literal["daily", "weekly", "monthly"] = "daily",
    date_from: date | None = None, date_to: date | None = None, branch_id: int | None = None,
):
    """Completed-invoice totals bucketed by local day / ISO week (Monday) / month. Defaults to today."""
    d_to = date_to or _today(ctx)
    d_from = date_from or d_to
    return reports.sales_report(ctx, period, d_from, d_to, branch_id)


@router.get("/reports/top-products", response_model=list[TopProductOut])
def top_products(
    ctx: Ctx = Depends(report_user), date_from: date | None = None, date_to: date | None = None,
    branch_id: int | None = None, limit: int = Query(10, ge=1, le=100),
):
    d_to = date_to or _today(ctx)
    d_from = date_from or d_to
    return reports.top_products(ctx, d_from, d_to, branch_id, limit)


class AuditLogOut(ORM):
    id: int
    branch_id: int | None
    user_id: int | None
    action: str
    entity_type: str
    entity_id: int | None
    details: dict | None
    created_at: datetime


@router.get("/audit-logs", response_model=Page[AuditLogOut], tags=["audit"])
def audit_logs(
    ctx: Ctx = Depends(owner_only), action: str | None = None, entity_type: str | None = None,
    entity_id: int | None = None, limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
):
    conds = [AuditLog.business_id == ctx.business_id]
    if action:
        conds.append(AuditLog.action == action)
    if entity_type:
        conds.append(AuditLog.entity_type == entity_type)
    if entity_id is not None:
        conds.append(AuditLog.entity_id == entity_id)
    total = ctx.db.scalar(select(func.count(AuditLog.id)).where(*conds))
    items = ctx.db.scalars(select(AuditLog).where(*conds).order_by(AuditLog.id.desc()).limit(limit).offset(offset)).all()
    return Page(items=items, total=total, limit=limit, offset=offset)
