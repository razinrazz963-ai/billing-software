"""Create (or reset the password of) the platform super admin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD
in .env or the environment.

Usage:  python -m scripts.create_superadmin
"""

import sys

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import User
from app.models.user import Role


def main() -> None:
    s = get_settings()
    email = (s.SUPERADMIN_EMAIL or "").strip().lower()
    password = s.SUPERADMIN_PASSWORD or ""
    if not email or len(password) < 12:
        sys.exit("Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD (min 12 chars) in .env")
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            db.add(User(email=email, full_name="Platform Admin", password_hash=hash_password(password), role=Role.SUPER_ADMIN))
            print(f"Created super admin {email}")
        elif user.role != Role.SUPER_ADMIN:
            sys.exit(f"{email} already exists as a non-admin user")
        else:
            user.password_hash = hash_password(password)
            user.is_active = True
            print(f"Reset password for super admin {email}")
        db.commit()


if __name__ == "__main__":
    main()
