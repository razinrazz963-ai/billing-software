/*
 * Pure, DB-free pricing engine. All money math uses Decimal.
 *
 * Per line:
 *   gross = qty * unit_price
 *   line_discount (percent of gross, or fixed amount, capped at gross)
 *   invoice discount is distributed pro-rata to (gross - line_discount); the last line absorbs the remainder
 *   net = gross - line_discount - share
 *   exclusive: taxable = net, tax = taxable * rate / 100
 *   inclusive: tax = net * rate / (100 + rate), taxable = net - tax
 *   line_total = taxable + tax
 * Optional round-off rounds grand_total to the nearest whole currency unit.
 */
import { D, HUNDRED, ZERO, min, roundMoney, sum } from '../lib/money.js'

function discountAmount(base, d, dp) {
  if (!d || base.lte(0)) return ZERO
  const amt = d.type === 'percent' ? base.mul(d.value).div(HUNDRED) : D(d.value)
  return min(roundMoney(amt, dp), base)
}

/**
 * @param {Array<{product_id, product_name, sku, unit, quantity, unit_price, tax_rate, discount?}>} lines
 * @param {{prices_include_tax: boolean, decimals?: number, invoice_discount?: {type, value}|null, round_off_total?: boolean}} opts
 */
export function calculate(lines, { prices_include_tax, decimals = 2, invoice_discount = null, round_off_total = false }) {
  const dp = decimals
  const results = lines.map((li) => {
    const quantity = D(li.quantity)
    const unit_price = D(li.unit_price)
    const gross = roundMoney(quantity.mul(unit_price), dp)
    return {
      product_id: li.product_id, product_name: li.product_name, sku: li.sku, unit: li.unit,
      quantity, unit_price, gross_amount: gross, line_discount: discountAmount(gross, li.discount, dp),
      invoice_discount_share: ZERO, taxable_amount: ZERO, tax_rate: D(li.tax_rate), tax_amount: ZERO, line_total: ZERO,
    }
  })

  const afterLine = sum(results.map((r) => r.gross_amount.minus(r.line_discount)))
  const invDisc = discountAmount(afterLine, invoice_discount, dp)

  if (invDisc.gt(0)) {
    let remaining = invDisc
    const eligible = results.filter((r) => r.gross_amount.minus(r.line_discount).gt(0))
    eligible.forEach((r, i) => {
      const base = r.gross_amount.minus(r.line_discount)
      const share = i === eligible.length - 1 ? remaining : min(roundMoney(invDisc.mul(base).div(afterLine), dp), remaining)
      r.invoice_discount_share = share
      remaining = remaining.minus(share)
    })
  }

  const t = {
    lines: results, gross_total: ZERO, discount_total: ZERO, invoice_discount: invDisc,
    taxable_total: ZERO, tax_total: ZERO, round_off: ZERO, grand_total: ZERO,
  }
  for (const r of results) {
    const net = r.gross_amount.minus(r.line_discount).minus(r.invoice_discount_share)
    if (prices_include_tax) {
      r.tax_amount = roundMoney(net.mul(r.tax_rate).div(HUNDRED.plus(r.tax_rate)), dp)
      r.taxable_amount = net.minus(r.tax_amount)
    } else {
      r.taxable_amount = net
      r.tax_amount = roundMoney(net.mul(r.tax_rate).div(HUNDRED), dp)
    }
    r.line_total = r.taxable_amount.plus(r.tax_amount)
    t.gross_total = t.gross_total.plus(r.gross_amount)
    t.discount_total = t.discount_total.plus(r.line_discount).plus(r.invoice_discount_share)
    t.taxable_total = t.taxable_total.plus(r.taxable_amount)
    t.tax_total = t.tax_total.plus(r.tax_amount)
  }

  const subtotal = t.taxable_total.plus(t.tax_total)
  if (round_off_total) {
    t.grand_total = roundMoney(subtotal, 0)
    t.round_off = t.grand_total.minus(subtotal)
  } else {
    t.grand_total = subtotal
  }
  t.grand_total = roundMoney(t.grand_total, dp)
  t.round_off = roundMoney(t.round_off, dp)
  return t
}
