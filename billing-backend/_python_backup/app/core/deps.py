"""Request-scoped auth/tenant context and authorization dependencies.

Every tenant query MUST filter by `ctx.business_id`. Branch-scoped roles (manager, cashier)
must go through `ctx.get_branch()` / `ctx.branch_filter()`.
"""

from collections.abc import Callable
from dataclasses import dataclass

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, true
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.exceptions import bad_request, forbidden, not_found, unauthorized
from app.core.security import decode_token
from app.models import Branch, Business, BusinessSettings, User
from app.models.user import Role

bearer = HTTPBearer(auto_error=False)

BUSINESS_ROLES = (Role.OWNER, Role.MANAGER, Role.CASHIER)
MANAGEMENT_ROLES = (Role.OWNER, Role.MANAGER)


@dataclass
class Ctx:
    db: Session
    user: User
    business: Business | None

    @property
    def role(self) -> Role:
        return Role(self.user.role)

    @property
    def business_id(self) -> int:
        assert self.business is not None
        return self.business.id

    @property
    def settings(self) -> BusinessSettings:
        assert self.business is not None
        return self.business.settings

    @property
    def is_branch_scoped(self) -> bool:
        return self.role in (Role.MANAGER, Role.CASHIER)

    def get_branch(self, branch_id: int | None) -> Branch:
        """Resolve a branch the user may act on. Branch-scoped users default to their own branch."""
        if branch_id is None:
            if self.is_branch_scoped:
                branch_id = self.user.branch_id
            else:
                # owners: default to the only branch, otherwise branch_id is required
                ids = self.db.scalars(select(Branch.id).where(Branch.business_id == self.business_id).limit(2)).all()
                if len(ids) != 1:
                    raise bad_request("branch_required", "branch_id is required for businesses with multiple branches")
                branch_id = ids[0]
        if self.is_branch_scoped and branch_id != self.user.branch_id:
            raise forbidden("No access to this branch")
        branch = self.db.scalar(select(Branch).where(Branch.id == branch_id, Branch.business_id == self.business_id))
        if branch is None:
            raise not_found("Branch")
        return branch

    def branch_filter(self, column, branch_id: int | None):
        """SQL condition restricting `column` to branches visible to the user."""
        if self.is_branch_scoped:
            if branch_id is not None and branch_id != self.user.branch_id:
                raise forbidden("No access to this branch")
            return column == self.user.branch_id
        if branch_id is not None:
            return column == branch_id
        return true()

    def require_module(self, module: str) -> None:
        if module not in (self.business.enabled_modules or []):
            raise forbidden(f"Module '{module}' is not enabled for this business", code="module_disabled")


def get_ctx(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)
) -> Ctx:
    if creds is None or creds.scheme.lower() != "bearer":
        raise unauthorized()
    try:
        payload = decode_token(creds.credentials, "access")
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise unauthorized("Invalid or expired token")
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise unauthorized("User inactive or not found")
    business = None
    if user.role != Role.SUPER_ADMIN:
        business = db.get(Business, user.business_id) if user.business_id else None
        if business is None:
            raise unauthorized("User has no business")
        if not business.is_active:
            raise forbidden("Business is deactivated", code="business_inactive")
        if user.role in (Role.MANAGER, Role.CASHIER):
            branch = db.get(Branch, user.branch_id) if user.branch_id else None
            if branch is None or not branch.is_active or branch.business_id != business.id:
                raise forbidden("Assigned branch is inactive or missing", code="branch_inactive")
    return Ctx(db=db, user=user, business=business)


def require_roles(*roles: Role) -> Callable[..., Ctx]:
    def dep(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if ctx.role not in roles:
            raise forbidden("Insufficient role")
        return ctx

    return dep


def require_module(module: str, *roles: Role) -> Callable[..., Ctx]:
    allowed = roles or BUSINESS_ROLES

    def dep(ctx: Ctx = Depends(require_roles(*allowed))) -> Ctx:
        ctx.require_module(module)
        return ctx

    return dep


super_admin = require_roles(Role.SUPER_ADMIN)
any_business_user = require_roles(*BUSINESS_ROLES)
management = require_roles(*MANAGEMENT_ROLES)
owner_only = require_roles(Role.OWNER)
