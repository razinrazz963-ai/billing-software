from sqlalchemy.orm import Session

from app.models import AuditLog, User


def record(
    db: Session,
    user: User | None,
    action: str,
    entity_type: str,
    entity_id: int | None = None,
    details: dict | None = None,
    business_id: int | None = None,
    branch_id: int | None = None,
) -> None:
    """Adds an audit entry to the current transaction (committed with the business change)."""
    db.add(
        AuditLog(
            business_id=business_id if business_id is not None else (user.business_id if user else None),
            branch_id=branch_id,
            user_id=user.id if user else None,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
        )
    )
