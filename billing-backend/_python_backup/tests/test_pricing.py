from decimal import Decimal as D

from app.services.pricing import Discount, LineInput, calculate


def line(pid, qty, price, rate, disc=None):
    return LineInput(product_id=pid, product_name=f"p{pid}", sku=f"s{pid}", unit="pcs", quantity=D(qty),
                     unit_price=D(price), tax_rate=D(rate), discount=disc)


def test_exclusive_tax():
    t = calculate([line(1, "2", "100.00", "18"), line(2, "1", "50.00", "5")], prices_include_tax=False)
    assert t.gross_total == D("250.00")
    assert t.tax_total == D("38.50")  # 36 + 2.50
    assert t.grand_total == D("288.50")


def test_inclusive_tax():
    t = calculate([line(1, "1", "118.00", "18")], prices_include_tax=True)
    assert t.taxable_total == D("100.00")
    assert t.tax_total == D("18.00")
    assert t.grand_total == D("118.00")


def test_line_and_invoice_discount_prorated():
    t = calculate(
        [line(1, "1", "100.00", "10", Discount("percent", D("10"))), line(2, "1", "200.00", "0")],
        prices_include_tax=False, invoice_discount=Discount("amount", D("29.00")),
    )
    # after line discount: 90 + 200 = 290; invoice discount 29 split 9 / 20
    assert [l.invoice_discount_share for l in t.lines] == [D("9.00"), D("20.00")]
    assert t.discount_total == D("39.00")
    assert t.taxable_total == D("261.00")
    assert t.tax_total == D("8.10")
    assert t.grand_total == D("269.10")


def test_discount_shares_sum_exactly():
    t = calculate([line(i, "1", "3.33", "0") for i in range(3)], prices_include_tax=False,
                  invoice_discount=Discount("amount", D("1.00")))
    assert sum(l.invoice_discount_share for l in t.lines) == D("1.00")
    assert t.grand_total == D("8.99")


def test_discount_capped_at_gross():
    t = calculate([line(1, "1", "10.00", "0", Discount("amount", D("50")))], prices_include_tax=False)
    assert t.grand_total == D("0.00")


def test_round_off_and_fractional_qty():
    t = calculate([line(1, "1.255", "40.00", "5")], prices_include_tax=False, round_off_total=True)
    # gross 50.20, tax 2.51 -> 52.71 -> 53
    assert t.gross_total == D("50.20")
    assert t.grand_total == D("53.00")
    assert t.round_off == D("0.29")


def test_three_decimal_currency():
    t = calculate([line(1, "1", "1.000", "5")], prices_include_tax=False, decimals=3)
    assert t.tax_total == D("0.050")
    assert t.grand_total == D("1.050")
