"""Tenant-side configuration: settings, branches, counters, staff."""

from fastapi import APIRouter, Depends, status
from sqlalchemy import select

from app.core.deps import Ctx, any_business_user, management, owner_only
from app.core.exceptions import bad_request, conflict, forbidden, not_found
from app.core.security import hash_password
from app.models import Branch, Counter, RefreshToken, User
from app.models.user import Role
from app.schemas.tenant import (
    BranchIn, BranchOut, BranchUpdate, CounterIn, CounterOut, CounterUpdate, SettingsOut, SettingsUpdate,
    StaffCreate, StaffUpdate, UserOut,
)
from app.services import audit
from app.services.tenant import create_branch, ensure_email_free

router = APIRouter(tags=["business"])


# ---------- settings ----------
@router.get("/settings", response_model=SettingsOut)
def get_settings_(ctx: Ctx = Depends(any_business_user)):
    return ctx.settings


@router.patch("/settings", response_model=SettingsOut)
def update_settings(data: SettingsUpdate, ctx: Ctx = Depends(owner_only)):
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    for k, v in changes.items():
        setattr(ctx.settings, k, v)
    audit.record(ctx.db, ctx.user, "settings.updated", "business_settings", ctx.settings.id,
                 {k: str(v) for k, v in changes.items()})
    ctx.db.commit()
    return ctx.settings


# ---------- branches ----------
@router.get("/branches", response_model=list[BranchOut])
def list_branches(ctx: Ctx = Depends(any_business_user)):
    q = select(Branch).where(Branch.business_id == ctx.business_id, ctx.branch_filter(Branch.id, None))
    return ctx.db.scalars(q.order_by(Branch.id)).all()


@router.post("/branches", response_model=BranchOut, status_code=status.HTTP_201_CREATED)
def add_branch(data: BranchIn, ctx: Ctx = Depends(owner_only)):
    b = create_branch(ctx.db, ctx.business_id, data)
    audit.record(ctx.db, ctx.user, "branch.created", "branch", b.id, {"code": b.code}, branch_id=b.id)
    ctx.db.commit()
    return b


@router.patch("/branches/{branch_id}", response_model=BranchOut)
def update_branch(branch_id: int, data: BranchUpdate, ctx: Ctx = Depends(owner_only)):
    b = ctx.get_branch(branch_id)
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    for k, v in changes.items():
        setattr(b, k, v)
    audit.record(ctx.db, ctx.user, "branch.updated", "branch", b.id, changes, branch_id=b.id)
    ctx.db.commit()
    return b


# ---------- counters ----------
@router.get("/branches/{branch_id}/counters", response_model=list[CounterOut])
def list_counters(branch_id: int, ctx: Ctx = Depends(any_business_user)):
    b = ctx.get_branch(branch_id)
    return ctx.db.scalars(select(Counter).where(Counter.branch_id == b.id).order_by(Counter.id)).all()


@router.post("/branches/{branch_id}/counters", response_model=CounterOut, status_code=status.HTTP_201_CREATED)
def add_counter(branch_id: int, data: CounterIn, ctx: Ctx = Depends(management)):
    b = ctx.get_branch(branch_id)
    if ctx.db.scalar(select(Counter.id).where(Counter.branch_id == b.id, Counter.name == data.name)):
        raise conflict("counter_name_taken", "Counter name already exists in this branch")
    c = Counter(business_id=ctx.business_id, branch_id=b.id, name=data.name)
    ctx.db.add(c)
    ctx.db.flush()
    audit.record(ctx.db, ctx.user, "counter.created", "counter", c.id, {"name": c.name}, branch_id=b.id)
    ctx.db.commit()
    return c


@router.patch("/counters/{counter_id}", response_model=CounterOut)
def update_counter(counter_id: int, data: CounterUpdate, ctx: Ctx = Depends(management)):
    c = ctx.db.scalar(select(Counter).where(Counter.id == counter_id, Counter.business_id == ctx.business_id))
    if c is None:
        raise not_found("Counter")
    ctx.get_branch(c.branch_id)
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    for k, v in changes.items():
        setattr(c, k, v)
    audit.record(ctx.db, ctx.user, "counter.updated", "counter", c.id, changes, branch_id=c.branch_id)
    ctx.db.commit()
    return c


# ---------- staff ----------
def _can_manage(ctx: Ctx, role: str, branch_id: int | None) -> None:
    if ctx.role == Role.OWNER:
        if role not in (Role.MANAGER, Role.CASHIER):
            raise forbidden("Owners can manage managers and cashiers only (owners are managed by the platform admin)")
    elif ctx.role == Role.MANAGER:
        if role != Role.CASHIER or branch_id != ctx.user.branch_id:
            raise forbidden("Managers can only manage cashiers in their own branch")
    else:
        raise forbidden()


@router.get("/users", response_model=list[UserOut])
def list_staff(ctx: Ctx = Depends(management)):
    q = select(User).where(User.business_id == ctx.business_id)
    if ctx.role == Role.MANAGER:
        q = q.where(User.branch_id == ctx.user.branch_id)
    return ctx.db.scalars(q.order_by(User.id)).all()


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_staff(data: StaffCreate, ctx: Ctx = Depends(management)):
    _can_manage(ctx, data.role, data.branch_id)
    if data.branch_id is None:
        raise bad_request("branch_required", "Managers and cashiers must be assigned to a branch")
    ctx.get_branch(data.branch_id)
    u = User(business_id=ctx.business_id, branch_id=data.branch_id, email=ensure_email_free(ctx.db, data.email),
             full_name=data.full_name, password_hash=hash_password(data.password), role=data.role.value)
    ctx.db.add(u)
    ctx.db.flush()
    audit.record(ctx.db, ctx.user, "user.created", "user", u.id, {"role": u.role}, branch_id=u.branch_id)
    ctx.db.commit()
    return u


@router.patch("/users/{user_id}", response_model=UserOut)
def update_staff(user_id: int, data: StaffUpdate, ctx: Ctx = Depends(management)):
    u = ctx.db.scalar(select(User).where(User.id == user_id, User.business_id == ctx.business_id))
    if u is None:
        raise not_found("User")
    _can_manage(ctx, u.role, u.branch_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("branch_id") is not None:
        _can_manage(ctx, u.role, changes["branch_id"])
        ctx.get_branch(changes["branch_id"])
        u.branch_id = changes["branch_id"]
    if changes.get("full_name"):
        u.full_name = changes["full_name"]
    if changes.get("is_active") is not None:
        u.is_active = changes["is_active"]
    if changes.get("password"):
        u.password_hash = hash_password(changes["password"])
    if changes.get("password") or changes.get("is_active") is False:
        for t in ctx.db.scalars(select(RefreshToken).where(RefreshToken.user_id == u.id, RefreshToken.revoked.is_(False))):
            t.revoked = True
    audit.record(ctx.db, ctx.user, "user.updated", "user", u.id,
                 {k: ("***" if k == "password" else v) for k, v in changes.items()}, branch_id=u.branch_id)
    ctx.db.commit()
    return u
