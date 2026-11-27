from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import conflict
from app.core.features import preset_modules
from app.core.security import hash_password
from app.models import Branch, Business, BusinessSettings, Counter, InvoiceSequence, User
from app.models.user import Role
from app.schemas.tenant import BranchIn, BusinessCreate
from app.services import audit


def ensure_email_free(db: Session, email: str) -> str:
    email = email.strip().lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise conflict("email_taken", "A user with this email already exists")
    return email


def create_branch(db: Session, business_id: int, data: BranchIn) -> Branch:
    if db.scalar(select(Branch.id).where(Branch.business_id == business_id, Branch.code == data.code.upper())):
        raise conflict("branch_code_taken", "Branch code already exists")
    branch = Branch(business_id=business_id, name=data.name, code=data.code.upper(), address=data.address, phone=data.phone)
    db.add(branch)
    db.flush()
    db.add(InvoiceSequence(branch_id=branch.id, next_number=1))
    db.add(Counter(business_id=business_id, branch_id=branch.id, name="Counter 1"))
    return branch


def create_business(db: Session, actor: User, data: BusinessCreate) -> Business:
    email = ensure_email_free(db, data.owner.email)
    modules = [m.value for m in data.enabled_modules] if data.enabled_modules is not None else preset_modules(data.business_type)
    business = Business(name=data.name, business_type=data.business_type.value, enabled_modules=modules)
    db.add(business)
    db.flush()
    settings_kwargs = data.settings.model_dump(exclude_none=True) if data.settings else {}
    db.add(BusinessSettings(business_id=business.id, **settings_kwargs))
    create_branch(db, business.id, data.first_branch)
    owner = User(
        business_id=business.id, email=email, full_name=data.owner.full_name,
        password_hash=hash_password(data.owner.password), role=Role.OWNER,
    )
    db.add(owner)
    db.flush()
    audit.record(db, actor, "business.created", "business", business.id,
                 {"name": business.name, "type": business.business_type, "owner_id": owner.id},
                 business_id=business.id)
    db.commit()
    db.refresh(business)
    return business
