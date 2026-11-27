from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, select

from app.core.deps import Ctx, require_module
from app.core.features import Module
from app.models import RegisterSession
from app.schemas.billing import RegisterCloseIn, RegisterOpenIn, RegisterOut, RegisterSummaryOut
from app.schemas.common import Page
from app.services import register as svc

router = APIRouter(prefix="/registers", tags=["register"])
reg_user = require_module(Module.REGISTER)


@router.post("/open", response_model=RegisterOut, status_code=status.HTTP_201_CREATED)
def open_register(data: RegisterOpenIn, ctx: Ctx = Depends(reg_user)):
    return svc.open_session(ctx, data.counter_id, data.opening_cash, data.notes)


@router.get("", response_model=Page[RegisterOut])
def list_sessions(
    ctx: Ctx = Depends(reg_user), branch_id: int | None = None, counter_id: int | None = None,
    status_: str | None = Query(None, alias="status"),
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
):
    conds = [RegisterSession.business_id == ctx.business_id, ctx.branch_filter(RegisterSession.branch_id, branch_id)]
    if counter_id is not None:
        conds.append(RegisterSession.counter_id == counter_id)
    if status_:
        conds.append(RegisterSession.status == status_)
    total = ctx.db.scalar(select(func.count(RegisterSession.id)).where(*conds))
    items = ctx.db.scalars(
        select(RegisterSession).where(*conds).order_by(RegisterSession.id.desc()).limit(limit).offset(offset)
    ).all()
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.get("/{session_id}", response_model=RegisterSummaryOut)
def session_summary(session_id: int, ctx: Ctx = Depends(reg_user)):
    return svc.summarize(ctx, svc.get_session(ctx, session_id))


@router.post("/{session_id}/close", response_model=RegisterSummaryOut)
def close_register(session_id: int, data: RegisterCloseIn, ctx: Ctx = Depends(reg_user)):
    return svc.close_session(ctx, session_id, data.counted_cash, data.notes)
