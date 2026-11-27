from concurrent.futures import ThreadPoolExecutor

from tests.conftest import API, PASSWORD, add_stock, login, make_product


def _checkout(client, h, key, body):
    return client.post(f"{API}/billing/checkout", headers={**h, "Idempotency-Key": key}, json=body)


def _stock(client, h, pid):
    items = client.get(f"{API}/inventory/stock", headers=h).json()["items"]
    return next(i["quantity"] for i in items if i["product_id"] == pid)


def test_checkout_end_to_end(client, shop):
    h, bid = shop["owner_h"], shop["branch_id"]
    p1 = make_product(client, h, sku="A", price="100.00", tax="18")
    p2 = make_product(client, h, sku="B", price="50.00", tax="5")
    add_stock(client, h, p1["id"], "10")
    add_stock(client, h, p2["id"], "10")
    body = {"branch_id": bid, "items": [{"product_id": p1["id"], "quantity": "2"},
                                        {"product_id": p2["id"], "quantity": "1"}],
            "payments": [{"method": "card", "amount": "200.00"}, {"method": "cash", "amount": "100.00"}]}
    r = _checkout(client, h, "e2e-key-001", body)
    assert r.status_code == 201, r.text
    inv = r.json()
    assert inv["grand_total"] == "288.50"
    assert inv["tax_total"] == "38.50"
    assert inv["change_due"] == "11.50"
    assert inv["amount_paid"] == "288.50" and inv["balance_due"] == "0.00"
    assert inv["payment_status"] == "paid"
    assert inv["invoice_number"] == "INV-MAIN-000001"
    assert {p["method"]: p["amount"] for p in inv["payments"]} == {"card": "200.00", "cash": "88.50"}
    assert _stock(client, h, p1["id"]) == "8.000"
    # price change later does not alter the stored invoice
    client.patch(f"{API}/products/{p1['id']}", headers=h, json={"price": "999.00"})
    again = client.get(f"{API}/invoices/{inv['id']}", headers=h).json()
    assert again["items"][0]["unit_price"] == "100.00"
    # numbering increments
    r2 = _checkout(client, h, "e2e-key-002", {**body, "payments": [{"method": "cash", "amount": "5000.00"}]})
    assert r2.status_code == 201 and r2.json()["invoice_number"] == "INV-MAIN-000002"


def test_client_prices_are_ignored(client, shop):
    h = shop["owner_h"]
    p = make_product(client, h, sku="A", price="100.00", tax="0")
    add_stock(client, h, p["id"])
    r = _checkout(client, h, "ignore-key-01", {"items": [{"product_id": p["id"], "quantity": "1", "price": "1"}],
                                               "branch_id": shop["branch_id"], "grand_total": "1",
                                               "payments": [{"method": "cash", "amount": "100.00"}]})
    assert r.status_code == 201 and r.json()["grand_total"] == "100.00"


def test_duplicate_checkout_is_idempotent(client, shop):
    h = shop["owner_h"]
    p = make_product(client, h, sku="A", price="10.00", tax="0")
    add_stock(client, h, p["id"], "5")
    body = {"branch_id": shop["branch_id"], "items": [{"product_id": p["id"], "quantity": "1"}],
            "payments": [{"method": "cash", "amount": "10.00"}]}
    r1 = _checkout(client, h, "dup-key-0001", body)
    r2 = _checkout(client, h, "dup-key-0001", body)
    assert r1.status_code == 201 and r2.status_code == 200
    assert r2.headers["Idempotent-Replay"] == "true"
    assert r1.json()["id"] == r2.json()["id"]
    assert _stock(client, h, p["id"]) == "4.000"
    assert client.get(f"{API}/invoices", headers=h).json()["total"] == 1
    # same key, different payload -> 409
    r3 = _checkout(client, h, "dup-key-0001", {**body, "items": [{"product_id": p["id"], "quantity": "2"}],
                                               "payments": [{"method": "cash", "amount": "20.00"}]})
    assert r3.status_code == 409 and r3.json()["detail"]["code"] == "idempotency_key_reused"
    # missing key -> 422
    assert client.post(f"{API}/billing/checkout", headers=h, json=body).status_code == 422


def test_concurrent_duplicate_checkout(client, shop):
    h = shop["owner_h"]
    p = make_product(client, h, sku="A", price="10.00", tax="0")
    add_stock(client, h, p["id"], "50")
    body = {"branch_id": shop["branch_id"], "items": [{"product_id": p["id"], "quantity": "1"}],
            "payments": [{"method": "cash", "amount": "10.00"}]}
    with ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(lambda _: _checkout(client, h, "race-key-0001", body), range(4)))
    ok = [r for r in results if r.status_code in (200, 201)]
    assert ok, [r.text for r in results]
    assert len({r.json()["id"] for r in ok}) == 1
    assert client.get(f"{API}/invoices", headers=h).json()["total"] == 1
    assert _stock(client, h, p["id"]) == "49.000"


def test_insufficient_stock_rolls_back(client, shop):
    h = shop["owner_h"]
    p1 = make_product(client, h, sku="A", price="10.00", tax="0")
    p2 = make_product(client, h, sku="B", price="10.00", tax="0")
    add_stock(client, h, p1["id"], "5")
    add_stock(client, h, p2["id"], "1")
    r = _checkout(client, h, "nostock-key-1", {"branch_id": shop["branch_id"], "items": [
        {"product_id": p1["id"], "quantity": "2"}, {"product_id": p2["id"], "quantity": "3"}],
        "payments": [{"method": "cash", "amount": "50.00"}]})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "insufficient_stock"
    assert _stock(client, h, p1["id"]) == "5.000"  # first line not deducted
    assert client.get(f"{API}/invoices", headers=h).json()["total"] == 0


def test_payment_rules(client, shop):
    h = shop["owner_h"]
    p = make_product(client, h, sku="A", price="100.00", tax="0")
    add_stock(client, h, p["id"], "10")
    base = {"branch_id": shop["branch_id"], "items": [{"product_id": p["id"], "quantity": "1"}]}
    # card overpayment rejected
    r = _checkout(client, h, "pay-key-0001", {**base, "payments": [{"method": "card", "amount": "150.00"}]})
    assert r.json()["detail"]["code"] == "overpayment"
    # unknown method rejected
    r = _checkout(client, h, "pay-key-0002", {**base, "payments": [{"method": "bitcoin", "amount": "100.00"}]})
    assert r.json()["detail"]["code"] == "invalid_payment_method"
    # partial payment needs a customer
    r = _checkout(client, h, "pay-key-0003", {**base, "payments": [{"method": "cash", "amount": "40.00"}]})
    assert r.json()["detail"]["code"] == "customer_required"
    c = client.post(f"{API}/customers", headers=h, json={"name": "Ravi"}).json()
    r = _checkout(client, h, "pay-key-0004", {**base, "customer_id": c["id"],
                                              "payments": [{"method": "cash", "amount": "40.00"}]})
    inv = r.json()
    assert inv["payment_status"] == "partial" and inv["balance_due"] == "60.00"
    # settle balance with multiple payments
    r = client.post(f"{API}/invoices/{inv['id']}/payments", headers=h, json={"method": "upi", "amount": "70.00"})
    assert r.json()["detail"]["code"] == "overpayment"
    r = client.post(f"{API}/invoices/{inv['id']}/payments", headers=h, json={"method": "upi", "amount": "60.00"})
    assert r.status_code == 201 and r.json()["payment_status"] == "paid" and len(r.json()["payments"]) == 2


def test_cashier_discount_limit(client, shop):
    oh = shop["owner_h"]
    client.post(f"{API}/users", headers=oh, json={"email": "c@shop.io", "full_name": "C", "password": PASSWORD,
                                                  "role": "cashier", "branch_id": shop["branch_id"]})
    ch = login(client, "c@shop.io")
    p = make_product(client, oh, sku="A", price="100.00", tax="0")
    add_stock(client, oh, p["id"])
    items = [{"product_id": p["id"], "quantity": "1", "discount": {"type": "percent", "value": "25"}}]
    r = client.post(f"{API}/billing/quote", headers=ch, json={"items": items})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "discount_limit_exceeded"
    r = client.post(f"{API}/billing/quote", headers=oh, json={"items": items})
    assert r.status_code == 200 and r.json()["grand_total"] == "75.00"


def test_cancel_restores_stock_and_keeps_invoice(client, shop):
    h = shop["owner_h"]
    p = make_product(client, h, sku="A", price="10.00", tax="0")
    add_stock(client, h, p["id"], "5")
    inv = _checkout(client, h, "cancel-key-01", {"branch_id": shop["branch_id"],
                                                 "items": [{"product_id": p["id"], "quantity": "3"}],
                                                 "payments": [{"method": "cash", "amount": "30.00"}]}).json()
    assert _stock(client, h, p["id"]) == "2.000"
    r = client.post(f"{API}/invoices/{inv['id']}/cancel", headers=h, json={"reason": "wrong items"})
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert _stock(client, h, p["id"]) == "5.000"
    assert client.post(f"{API}/invoices/{inv['id']}/cancel", headers=h, json={"reason": "again"}).status_code == 400
    assert client.get(f"{API}/invoices/{inv['id']}", headers=h).status_code == 200


def test_register_flow_and_reports(client, admin_h, shop):
    h, bid = shop["owner_h"], shop["branch_id"]
    client.patch(f"{API}/settings", headers=h, json={"require_open_register": True})
    counter = client.get(f"{API}/branches/{bid}/counters", headers=h).json()[0]
    p = make_product(client, h, sku="A", price="100.00", tax="0")
    add_stock(client, h, p["id"])
    body = {"branch_id": bid, "counter_id": counter["id"], "items": [{"product_id": p["id"], "quantity": "1"}],
            "payments": [{"method": "cash", "amount": "150.00"}]}
    r = _checkout(client, h, "reg-key-0001", body)
    assert r.json()["detail"]["code"] == "register_not_open"
    s = client.post(f"{API}/registers/open", headers=h, json={"counter_id": counter["id"], "opening_cash": "500.00"})
    assert s.status_code == 201
    assert client.post(f"{API}/registers/open", headers=h,
                       json={"counter_id": counter["id"], "opening_cash": "1.00"}).status_code == 409
    assert _checkout(client, h, "reg-key-0002", body).status_code == 201
    assert _checkout(client, h, "reg-key-0003", {**body, "payments": [{"method": "card", "amount": "100.00"}]}).status_code == 201
    r = client.post(f"{API}/registers/{s.json()['id']}/close", headers=h, json={"counted_cash": "590.00"})
    out = r.json()
    assert out["expected_cash"] == "600.00"
    assert out["session"]["cash_difference"] == "-10.00"
    assert out["payments_by_method"] == {"cash": "100.00", "card": "100.00"}
    rep = client.get(f"{API}/reports/sales", headers=h).json()
    assert rep["totals"]["invoice_count"] == 2 and rep["totals"]["grand_total"] == "200.00"
    top = client.get(f"{API}/reports/top-products", headers=h).json()
    assert top[0]["quantity"] == "2.000"
