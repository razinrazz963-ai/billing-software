"""Test fixtures. Uses TEST_DATABASE_URL (PostgreSQL recommended) or falls back to a temp SQLite file.
WARNING: all tables in the test database are dropped and recreated."""

import os
import tempfile
import uuid
import warnings

os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-that-is-long-enough-1234567890")
_tmp = os.path.join(tempfile.gettempdir(), f"billing_test_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{_tmp}"
warnings.filterwarnings("ignore", message=".*Decimal objects natively.*")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import event  # noqa: E402

from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base, User  # noqa: E402
from app.models.user import Role  # noqa: E402

if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

API = "/api/v1"
PASSWORD = "Passw0rd!123"


@pytest.fixture(autouse=True)
def _db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        db.add(User(email="admin@test.io", full_name="Admin", password_hash=hash_password(PASSWORD), role=Role.SUPER_ADMIN))
        db.commit()
    yield


@pytest.fixture
def client():
    return TestClient(app)


def login(client, email, password=PASSWORD) -> dict:
    r = client.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def make_business(client, admin_h, name="Shop", owner_email="owner@shop.io", btype="retail", settings=None):
    r = client.post(f"{API}/admin/businesses", headers=admin_h, json={
        "name": name, "business_type": btype,
        "settings": settings or {"currency": "INR", "timezone": "Asia/Kolkata", "require_open_register": False},
        "owner": {"email": owner_email, "full_name": "Owner", "password": PASSWORD},
        "first_branch": {"name": "Main", "code": "MAIN"},
    })
    assert r.status_code == 201, r.text
    return r.json()


def make_product(client, h, sku="P1", price="100.00", tax="18", **extra):
    r = client.post(f"{API}/products", headers=h, json={"name": f"Product {sku}", "sku": sku, "price": price,
                                                         "tax_rate": tax, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def add_stock(client, h, product_id, qty="10", branch_id=None):
    r = client.post(f"{API}/inventory/adjustments", headers=h, json={
        "branch_id": branch_id, "product_id": product_id, "movement_type": "purchase", "quantity": qty})
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
def admin_h(client):
    return login(client, "admin@test.io")


@pytest.fixture
def shop(client, admin_h):
    """A retail business with owner logged in."""
    b = make_business(client, admin_h)
    owner_h = login(client, "owner@shop.io")
    return {"business": b, "branch_id": b["branches"][0]["id"], "owner_h": owner_h}
