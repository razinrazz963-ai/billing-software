from tests.conftest import API, PASSWORD, add_stock, login, make_business, make_product


def _two_shops(client, admin_h):
    a = make_business(client, admin_h, name="A", owner_email="a@a.io")
    b = make_business(client, admin_h, name="B", owner_email="b@b.io")
    return a, login(client, "a@a.io"), b, login(client, "b@b.io")


def test_cross_tenant_reads_and_writes_are_blocked(client, admin_h):
    a, ah, b, bh = _two_shops(client, admin_h)
    pa = make_product(client, ah, sku="A1")
    add_stock(client, ah, pa["id"])
    ca = client.post(f"{API}/customers", headers=ah, json={"name": "Cust A", "phone": "9999"}).json()
    inv = client.post(f"{API}/billing/checkout", headers={**ah, "Idempotency-Key": "key-a-0001"}, json={
        "items": [{"product_id": pa["id"], "quantity": "1"}], "branch_id": a["branches"][0]["id"],
        "payments": [{"method": "cash", "amount": "118.00"}]}).json()

    # B cannot see A's data
    assert client.get(f"{API}/products/{pa['id']}", headers=bh).status_code == 404
    assert client.get(f"{API}/products", headers=bh).json()["total"] == 0
    assert client.get(f"{API}/customers/{ca['id']}", headers=bh).status_code == 404
    assert client.get(f"{API}/invoices/{inv['id']}", headers=bh).status_code == 404
    assert client.get(f"{API}/invoices", headers=bh).json()["total"] == 0
    assert client.get(f"{API}/products/lookup", params={"code": "A1"}, headers=bh).status_code == 404

    # B cannot modify A's data
    assert client.patch(f"{API}/products/{pa['id']}", headers=bh, json={"price": "1.00"}).status_code == 404
    assert client.post(f"{API}/invoices/{inv['id']}/cancel", headers=bh, json={"reason": "hack"}).status_code == 404
    assert client.post(f"{API}/inventory/adjustments", headers=bh, json={
        "product_id": pa["id"], "movement_type": "purchase", "quantity": "5",
        "branch_id": b["branches"][0]["id"]}).status_code == 404

    # B cannot use A's branch or A's product in a checkout
    r = client.post(f"{API}/billing/checkout", headers={**bh, "Idempotency-Key": "key-b-0001"}, json={
        "items": [{"product_id": pa["id"], "quantity": "1"}], "branch_id": a["branches"][0]["id"],
        "payments": [{"method": "cash", "amount": "118.00"}]})
    assert r.status_code == 404
    r = client.post(f"{API}/billing/checkout", headers={**bh, "Idempotency-Key": "key-b-0002"}, json={
        "items": [{"product_id": pa["id"], "quantity": "1"}], "branch_id": b["branches"][0]["id"],
        "payments": [{"method": "cash", "amount": "118.00"}]})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "product_unavailable"

    # same idempotency key in another tenant is independent
    pb = make_product(client, bh, sku="A1")  # same SKU allowed in another tenant
    add_stock(client, bh, pb["id"])
    r = client.post(f"{API}/billing/checkout", headers={**bh, "Idempotency-Key": "key-a-0001"}, json={
        "items": [{"product_id": pb["id"], "quantity": "1"}], "branch_id": b["branches"][0]["id"],
        "payments": [{"method": "cash", "amount": "118.00"}]})
    assert r.status_code == 201

    # A's data untouched
    assert client.get(f"{API}/products/{pa['id']}", headers=ah).json()["price"] == "100.00"


def test_branch_scoping_for_cashier(client, shop):
    oh = shop["owner_h"]
    b2 = client.post(f"{API}/branches", headers=oh, json={"name": "Second", "code": "SEC"}).json()
    client.post(f"{API}/users", headers=oh, json={"email": "c1@shop.io", "full_name": "C1", "password": PASSWORD,
                                                  "role": "cashier", "branch_id": shop["branch_id"]})
    ch = login(client, "c1@shop.io")
    p = make_product(client, oh, sku="X")
    add_stock(client, oh, p["id"], branch_id=b2["id"])
    inv = client.post(f"{API}/billing/checkout", headers={**oh, "Idempotency-Key": "owner-b2-01"}, json={
        "items": [{"product_id": p["id"], "quantity": "1"}], "branch_id": b2["id"],
        "payments": [{"method": "card", "amount": "118.00"}]}).json()

    branches = client.get(f"{API}/branches", headers=ch).json()
    assert [x["id"] for x in branches] == [shop["branch_id"]]
    assert client.get(f"{API}/invoices/{inv['id']}", headers=ch).status_code == 404
    assert client.get(f"{API}/invoices", headers=ch).json()["total"] == 0
    assert client.get(f"{API}/inventory/stock", params={"branch_id": b2["id"]}, headers=ch).status_code == 403
    r = client.post(f"{API}/billing/checkout", headers={**ch, "Idempotency-Key": "cash-b2-01"}, json={
        "items": [{"product_id": p["id"], "quantity": "1"}], "branch_id": b2["id"],
        "payments": [{"method": "cash", "amount": "118.00"}]})
    assert r.status_code == 403


def test_manager_cannot_manage_other_branch_staff(client, shop):
    oh = shop["owner_h"]
    b2 = client.post(f"{API}/branches", headers=oh, json={"name": "Second", "code": "SEC"}).json()
    client.post(f"{API}/users", headers=oh, json={"email": "m@shop.io", "full_name": "M", "password": PASSWORD,
                                                  "role": "manager", "branch_id": shop["branch_id"]})
    other = client.post(f"{API}/users", headers=oh, json={"email": "c2@shop.io", "full_name": "C2",
                                                          "password": PASSWORD, "role": "cashier",
                                                          "branch_id": b2["id"]}).json()
    mh = login(client, "m@shop.io")
    assert client.patch(f"{API}/users/{other['id']}", headers=mh, json={"is_active": False}).status_code == 403
    r = client.post(f"{API}/users", headers=mh, json={"email": "c3@shop.io", "full_name": "C3", "password": PASSWORD,
                                                      "role": "cashier", "branch_id": b2["id"]})
    assert r.status_code == 403
