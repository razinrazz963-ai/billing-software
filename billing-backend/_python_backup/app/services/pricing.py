"""Pure, DB-free pricing engine. All money math uses Decimal.

Order of operations per line:
  gross = qty * unit_price
  line_discount (percent of gross, or fixed amount, capped at gross)
  invoice discount is distributed across lines pro-rata to (gross - line_discount);
  the last line absorbs rounding remainder so shares sum exactly.
  net = gross - line_discount - share
  exclusive pricing: taxable = net, tax = taxable * rate
  inclusive pricing: tax = net * rate / (100 + rate), taxable = net - tax
  line_total = taxable + tax
Optional round-off rounds grand_total to the nearest whole currency unit.
"""

from dataclasses import dataclass, field
from decimal import Decimal

from app.core.money import HUNDRED, ZERO, round_money


@dataclass
class Discount:
    type: str  # "percent" | "amount"
    value: Decimal


@dataclass
class LineInput:
    product_id: int
    product_name: str
    sku: str
    unit: str
    quantity: Decimal
    unit_price: Decimal
    tax_rate: Decimal
    discount: Discount | None = None


@dataclass
class LineResult:
    product_id: int
    product_name: str
    sku: str
    unit: str
    quantity: Decimal
    unit_price: Decimal
    gross_amount: Decimal
    line_discount: Decimal
    invoice_discount_share: Decimal = ZERO
    taxable_amount: Decimal = ZERO
    tax_rate: Decimal = ZERO
    tax_amount: Decimal = ZERO
    line_total: Decimal = ZERO


@dataclass
class Totals:
    lines: list[LineResult] = field(default_factory=list)
    gross_total: Decimal = ZERO
    discount_total: Decimal = ZERO
    invoice_discount: Decimal = ZERO
    taxable_total: Decimal = ZERO
    tax_total: Decimal = ZERO
    round_off: Decimal = ZERO
    grand_total: Decimal = ZERO


def _discount_amount(base: Decimal, d: Discount | None, dp: int) -> Decimal:
    if d is None or base <= 0:
        return ZERO
    amt = base * d.value / HUNDRED if d.type == "percent" else d.value
    return min(round_money(amt, dp), base)


def calculate(
    lines: list[LineInput],
    *,
    prices_include_tax: bool,
    decimals: int = 2,
    invoice_discount: Discount | None = None,
    round_off_total: bool = False,
) -> Totals:
    dp = decimals
    results: list[LineResult] = []
    for li in lines:
        gross = round_money(li.quantity * li.unit_price, dp)
        ld = _discount_amount(gross, li.discount, dp)
        results.append(
            LineResult(
                product_id=li.product_id, product_name=li.product_name, sku=li.sku, unit=li.unit,
                quantity=li.quantity, unit_price=li.unit_price, gross_amount=gross, line_discount=ld,
                tax_rate=li.tax_rate,
            )
        )

    after_line = sum((r.gross_amount - r.line_discount for r in results), ZERO)
    inv_disc = _discount_amount(after_line, invoice_discount, dp)

    # distribute invoice discount pro-rata
    if inv_disc > 0:
        remaining = inv_disc
        eligible = [r for r in results if r.gross_amount - r.line_discount > 0]
        for i, r in enumerate(eligible):
            base = r.gross_amount - r.line_discount
            share = remaining if i == len(eligible) - 1 else min(round_money(inv_disc * base / after_line, dp), remaining)
            r.invoice_discount_share = share
            remaining -= share

    t = Totals(lines=results, invoice_discount=inv_disc)
    for r in results:
        net = r.gross_amount - r.line_discount - r.invoice_discount_share
        if prices_include_tax:
            r.tax_amount = round_money(net * r.tax_rate / (HUNDRED + r.tax_rate), dp)
            r.taxable_amount = net - r.tax_amount
        else:
            r.taxable_amount = net
            r.tax_amount = round_money(net * r.tax_rate / HUNDRED, dp)
        r.line_total = r.taxable_amount + r.tax_amount
        t.gross_total += r.gross_amount
        t.discount_total += r.line_discount + r.invoice_discount_share
        t.taxable_total += r.taxable_amount
        t.tax_total += r.tax_amount

    subtotal = t.taxable_total + t.tax_total
    if round_off_total:
        t.grand_total = round_money(subtotal, 0)
        t.round_off = t.grand_total - subtotal
    else:
        t.grand_total = subtotal
    t.grand_total = round_money(t.grand_total, dp)
    t.round_off = round_money(t.round_off, dp)
    return t
