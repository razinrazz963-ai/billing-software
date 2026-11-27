"""Platform super-admin endpoints: manage client businesses."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.core.deps import Ctx, super_admin
from app.core.exceptions import bad_request, not_found
from app.core.features import IMPLEMENTED_MODULES, PRESETS, BusinessType
from app.core.security import hash_password
from app.models import Business, RefreshToken, User
from app.models.user import Role
from app.schemas.common import Page
from app.schemas.tenant import (
    BranchIn, BranchOut, BusinessCreate, BusinessDetailOut, BusinessOut, BusinessUpdate, ModulesUpdate, OwnerIn,
    SettingsOut, SettingsUpdate, StaffUpdate, UserOut,
)
from app.services import audit
from app.services.tenant import create_branch, create_business, ensure_email_free

router = APIRouter(prefix="/admin", tags=["super-admin"])


def _business(ctx: Ctx, business_id: int) -> Business:
    b = ctx.db.scalar(select(Business).options(selectinload(Business.branches)).where(Business.id == business_id))
    if b is None:
        raise not_found("Business")
    return b


@router.get("/presets")
def presets(ctx: Ctx = Depends(super_admin)):
    """Business-type presets and which modules currently have working endpoints."""
    return {
        "business_types": [t.value for t in BusinessType],
        "presets": {t.value: [m.value for m in mods] for t, mods in PRESETS.items()},
        "implemented_modules": sorted(m.value for m in IMPLEMENTED_MODULES),
    }


@router.get("/businesses", response_model=Page[BusinessOut])
def list_businesses(
    ctx: Ctx = Depends(super_admin), q: str | None = None, is_active: bool | None = None,
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
):
    conds = []
    if q:
        conds.append(Business.name.ilike(f"%{q}%"))
    if is_active is not None:
        conds.append(Business.is_active.is_(is_active))
    total = ctx.db.scalar(select(func.count(Business.id)).where(*conds))
    items = ctx.db.scalars(select(Business).where(*conds).order_by(Business.id).limit(limit).offset(offset)).all()
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.post("/businesses", response_model=BusinessDetailOut, status_code=status.HTTP_201_CREATED)
def create(data: BusinessCreate, ctx: Ctx = Depends(super_admin)):
    b = create_business(ctx.db, ctx.user, data)
    return _business(ctx, b.id)


@router.get("/businesses/{business_id}", response_model=BusinessDetailOut)
def get_business(business_id: int, ctx: Ctx = Depends(super_admin)):
    return _business(ctx, business_id)


@router.patch("/businesses/{business_id}", response_model=BusinessOut)
def update_business(business_id: int, data: BusinessUpdate, ctx: Ctx = Depends(super_admin)):
    b = _business(ctx, business_id)
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    for k, v in changes.items():
        setattr(b, k, v.value if k == "business_type" else v)
    if changes.get("is_active") is False:
        # sign out all users of the deactivated business
        user_ids = select(User.id).where(User.business_id == b.id)
        for t in ctx.db.scalars(select(RefreshToken).where(RefreshToken.user_id.in_(user_ids), RefreshToken.revoked.is_(False))):
            t.revoked = True
    audit.record(ctx.db, ctx.user, "business.updated", "business", b.id,
                 {k: str(v) for k, v in changes.items()}, business_id=b.id)
    ctx.db.commit()
    return b


@router.put("/businesses/{business_id}/modules", response_model=BusinessOut)
def set_modules(business_id: int, data: ModulesUpdate, ctx: Ctx = Depends(super_admin)):
    b = _business(ctx, business_id)
    b.enabled_modules = sorted({m.value for m in data.enabled_modules})
    audit.record(ctx.db, ctx.user, "business.modules_updated", "business", b.id,
                 {"enabled_modules": b.enabled_modules}, business_id=b.id)
    ctx.db.commit()
    return b


@router.patch("/businesses/{business_id}/settings", response_model=SettingsOut)
def update_settings(business_id: int, data: SettingsUpdate, ctx: Ctx = Depends(super_admin)):
    b = _business(ctx, business_id)
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    for k, v in changes.items():
        setattr(b.settings, k, v)
    audit.record(ctx.db, ctx.user, "settings.updated", "business_settings", b.settings.id,
                 {k: str(v) for k, v in changes.items()}, business_id=b.id)
    ctx.db.commit()
    return b.settings


@router.post("/businesses/{business_id}/branches", response_model=BranchOut, status_code=status.HTTP_201_CREATED)
def add_branch(business_id: int, data: BranchIn, ctx: Ctx = Depends(super_admin)):
    b = _business(ctx, business_id)
    branch = create_branch(ctx.db, b.id, data)
    audit.record(ctx.db, ctx.user, "branch.created", "branch", branch.id, {"code": branch.code}, business_id=b.id)
    ctx.db.commit()
    return branch


@router.get("/businesses/{business_id}/users", response_model=list[UserOut])
def business_users(business_id: int, ctx: Ctx = Depends(super_admin)):
    _business(ctx, business_id)
    return ctx.db.scalars(select(User).where(User.business_id == business_id).order_by(User.id)).all()


@router.post("/businesses/{business_id}/owners", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def add_owner(business_id: int, data: OwnerIn, ctx: Ctx = Depends(super_admin)):
    _business(ctx, business_id)
    u = User(business_id=business_id, email=ensure_email_free(ctx.db, data.email), full_name=data.full_name,
             password_hash=hash_password(data.password), role=Role.OWNER)
    ctx.db.add(u)
    ctx.db.flush()
    audit.record(ctx.db, ctx.user, "user.created", "user", u.id, {"role": "owner"}, business_id=business_id)
    ctx.db.commit()
    return u


@router.patch("/users/{user_id}", response_model=UserOut)
def update_owner(user_id: int, data: StaffUpdate, ctx: Ctx = Depends(super_admin)):
    u = ctx.db.get(User, user_id)
    if u is None or u.role == Role.SUPER_ADMIN:
        raise not_found("User")
    changes = data.model_dump(exclude_unset=True)
    if "branch_id" in changes:
        raise bad_request("not_supported", "Use the business staff endpoints to change branch assignment")
    if "full_name" in changes and changes["full_name"]:
        u.full_name = changes["full_name"]
    if changes.get("is_active") is not None:
        u.is_active = changes["is_active"]
    if changes.get("password"):
        u.password_hash = hash_password(changes["password"])
    if changes.get("password") or changes.get("is_active") is False:
        for t in ctx.db.scalars(select(RefreshToken).where(RefreshToken.user_id == u.id, RefreshToken.revoked.is_(False))):
            t.revoked = True
    audit.record(ctx.db, ctx.user, "user.updated", "user", u.id,
                 {k: ("***" if k == "password" else v) for k, v in changes.items()}, business_id=u.business_id)
    ctx.db.commit()
    return u
