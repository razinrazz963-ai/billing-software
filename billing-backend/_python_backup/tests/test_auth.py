from tests.conftest import API, PASSWORD, login


def test_login_and_me(client, shop):
    r = client.get(f"{API}/auth/me", headers=shop["owner_h"])
    assert r.status_code == 200
    body = r.json()
    assert body["role"] == "owner"
    assert "inventory" in body["enabled_modules"]


def test_wrong_password_and_unknown_email(client, shop):
    assert client.post(f"{API}/auth/login", json={"email": "owner@shop.io", "password": "nope"}).status_code == 401
    assert client.post(f"{API}/auth/login", json={"email": "ghost@x.io", "password": "nope"}).status_code == 401


def test_requires_token(client):
    assert client.get(f"{API}/products").status_code == 401
    bad = {"Authorization": "Bearer not-a-jwt"}
    assert client.get(f"{API}/products", headers=bad).status_code == 401


def test_refresh_rotation_and_reuse_detection(client, shop):
    r = client.post(f"{API}/auth/login", json={"email": "owner@shop.io", "password": PASSWORD})
    rt = r.json()["refresh_token"]
    r2 = client.post(f"{API}/auth/refresh", json={"refresh_token": rt})
    assert r2.status_code == 200
    new_rt = r2.json()["refresh_token"]
    # reusing the rotated token fails and revokes the whole family
    assert client.post(f"{API}/auth/refresh", json={"refresh_token": rt}).status_code == 401
    assert client.post(f"{API}/auth/refresh", json={"refresh_token": new_rt}).status_code == 401


def test_refresh_token_not_accepted_as_access(client, shop):
    r = client.post(f"{API}/auth/login", json={"email": "owner@shop.io", "password": PASSWORD})
    h = {"Authorization": f"Bearer {r.json()['refresh_token']}"}
    assert client.get(f"{API}/auth/me", headers=h).status_code == 401


def test_role_enforcement(client, shop):
    # owner cannot call super-admin endpoints
    assert client.get(f"{API}/admin/businesses", headers=shop["owner_h"]).status_code == 403
    # cashier cannot create products or view reports
    r = client.post(f"{API}/users", headers=shop["owner_h"], json={
        "email": "cash@shop.io", "full_name": "C", "password": PASSWORD, "role": "cashier",
        "branch_id": shop["branch_id"]})
    assert r.status_code == 201
    ch = login(client, "cash@shop.io")
    assert client.post(f"{API}/products", headers=ch, json={"name": "x", "sku": "x", "price": "1"}).status_code == 403
    assert client.get(f"{API}/reports/sales", headers=ch).status_code == 403
    # owner cannot create another owner
    r = client.post(f"{API}/users", headers=shop["owner_h"], json={
        "email": "o2@shop.io", "full_name": "O", "password": PASSWORD, "role": "owner", "branch_id": shop["branch_id"]})
    assert r.status_code == 403


def test_deactivated_business_blocked(client, admin_h, shop):
    bid = shop["business"]["id"]
    assert client.patch(f"{API}/admin/businesses/{bid}", headers=admin_h, json={"is_active": False}).status_code == 200
    r = client.get(f"{API}/products", headers=shop["owner_h"])
    assert r.status_code == 403 and r.json()["detail"]["code"] == "business_inactive"
    r = client.post(f"{API}/auth/login", json={"email": "owner@shop.io", "password": PASSWORD})
    assert r.status_code == 403


def test_disabled_module_blocked(client, admin_h, shop):
    bid = shop["business"]["id"]
    client.put(f"{API}/admin/businesses/{bid}/modules", headers=admin_h, json={"enabled_modules": ["reports"]})
    r = client.get(f"{API}/customers", headers=shop["owner_h"])
    assert r.status_code == 403 and r.json()["detail"]["code"] == "module_disabled"
