"""DEVELOPMENT-ONLY demo data. Refuses to run when APP_ENV=production.

Usage:  python -m scripts.seed_demo
Creates a super admin, an Indian cafe (INR, GST, tax-exclusive) and a UAE supermarket
(AED, VAT 5%, tax-inclusive) with branches, staff, products and stock. Safe to re-run.
"""

import sys
from decimal import Decimal as D

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import Business, Category, Counter, Product, User
from app.models.inventory import MovementType
from app.models.user import Role
from app.schemas.tenant import BranchIn, BusinessCreate, OwnerIn, SettingsBase
from app.services.inventory import apply_movement
from app.services.tenant import create_business

DEMO_PASSWORD = "Demo@12345"

DEMOS = [
    {
        "name": "Demo Chai Cafe", "type": "cafe", "domain": "cafe.demo",
        "settings": {"currency": "INR", "timezone": "Asia/Kolkata", "tax_label": "GST", "prices_include_tax": False,
                     "default_tax_rate": D("5"), "round_off_total": True, "invoice_prefix": "CAFE",
                     "tax_registration_no": "29ABCDE1234F1Z5", "require_open_register": True,
                     "payment_methods": ["cash", "card", "upi"]},
        "branch": ("Koramangala", "BLR1"),
        "categories": {"Beverages": [("Masala Chai", "CH-001", "8901000000011", "30.00", "5", True),
                                     ("Filter Coffee", "CF-001", "8901000000028", "45.00", "5", True)],
                       "Snacks": [("Samosa", "SN-001", None, "20.00", "5", True),
                                  ("Veg Puff", "SN-002", None, "35.00", "5", True)]},
    },
    {
        "name": "Demo Fresh Mart", "type": "supermarket", "domain": "mart.demo",
        "settings": {"currency": "AED", "timezone": "Asia/Dubai", "tax_label": "VAT", "prices_include_tax": True,
                     "default_tax_rate": D("5"), "invoice_prefix": "FM", "tax_registration_no": "100000000000003",
                     "require_open_register": False, "payment_methods": ["cash", "card"]},
        "branch": ("Deira", "DXB1"),
        "categories": {"Grocery": [("Basmati Rice 5kg", "GR-001", "6291000000017", "42.50", "5", False),
                                   ("Tomatoes (kg)", "GR-002", "6291000000024", "6.75", "5", False)],
                       "Dairy": [("Fresh Milk 1L", "DA-001", "6291000000031", "6.50", "5", False)]},
    },
]


def main() -> None:
    if get_settings().is_production:
        sys.exit("Refusing to seed demo data with APP_ENV=production")
    db = SessionLocal()
    try:
        admin = db.scalar(select(User).where(User.email == "superadmin@billing.demo"))
        if admin is None:
            admin = User(email="superadmin@billing.demo", full_name="Platform Admin",
                         password_hash=hash_password(DEMO_PASSWORD), role=Role.SUPER_ADMIN)
            db.add(admin)
            db.commit()

        for demo in DEMOS:
            if db.scalar(select(Business.id).where(Business.name == demo["name"])):
                print(f"skip: {demo['name']} exists")
                continue
            biz = create_business(db, admin, BusinessCreate(
                name=demo["name"], business_type=demo["type"], settings=SettingsBase(**demo["settings"]),
                owner=OwnerIn(email=f"owner@{demo['domain']}", full_name="Demo Owner", password=DEMO_PASSWORD),
                first_branch=BranchIn(name=demo["branch"][0], code=demo["branch"][1]),
            ))
            branch = biz.branches[0]
            db.add_all([
                User(business_id=biz.id, branch_id=branch.id, email=f"manager@{demo['domain']}", full_name="Demo Manager",
                     password_hash=hash_password(DEMO_PASSWORD), role=Role.MANAGER),
                User(business_id=biz.id, branch_id=branch.id, email=f"cashier@{demo['domain']}", full_name="Demo Cashier",
                     password_hash=hash_password(DEMO_PASSWORD), role=Role.CASHIER),
                Counter(business_id=biz.id, branch_id=branch.id, name="Counter 2"),
            ])
            for cat_name, products in demo["categories"].items():
                cat = Category(business_id=biz.id, name=cat_name)
                db.add(cat)
                db.flush()
                for name, sku, barcode, price, tax, _ in products:
                    fractional = "(kg)" in name
                    p = Product(business_id=biz.id, category_id=cat.id, name=name, sku=sku, barcode=barcode,
                                price=D(price), tax_rate=D(tax), unit="kg" if fractional else "pcs",
                                allow_fractional_qty=fractional)
                    db.add(p)
                    db.flush()
                    apply_movement(db, business_id=biz.id, branch_id=branch.id, product=p, change=D("100"),
                                   movement_type=MovementType.OPENING, user=admin, allow_negative=False,
                                   reference_type="seed")
            db.commit()
            print(f"created: {demo['name']} (owner@{demo['domain']}, manager@{demo['domain']}, cashier@{demo['domain']})")
        print(f"super admin: superadmin@billing.demo  |  all demo passwords: {DEMO_PASSWORD}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
