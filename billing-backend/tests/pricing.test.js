import 'dotenv/config'
import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.JWT_SECRET_KEY ||= 'test-secret-key-that-is-long-enough-1234567890'
process.env.DATA_STORE ||= 'memory'
const { calculate } = await import('../src/services/pricing.service.js')

const line = (id, qty, price, rate, discount = null) => ({
  product_id: id, product_name: `p${id}`, sku: `s${id}`, unit: 'pcs', quantity: qty, unit_price: price, tax_rate: rate, discount,
})
const s = (d, dp = 2) => d.toFixed(dp)

test('exclusive tax', () => {
  const t = calculate([line(1, '2', '100.00', '18'), line(2, '1', '50.00', '5')], { prices_include_tax: false })
  assert.equal(s(t.gross_total), '250.00')
  assert.equal(s(t.tax_total), '38.50')
  assert.equal(s(t.grand_total), '288.50')
})

test('inclusive tax', () => {
  const t = calculate([line(1, '1', '118.00', '18')], { prices_include_tax: true })
  assert.equal(s(t.taxable_total), '100.00')
  assert.equal(s(t.tax_total), '18.00')
  assert.equal(s(t.grand_total), '118.00')
})

test('line and invoice discount prorated', () => {
  const t = calculate(
    [line(1, '1', '100.00', '10', { type: 'percent', value: '10' }), line(2, '1', '200.00', '0')],
    { prices_include_tax: false, invoice_discount: { type: 'amount', value: '29.00' } },
  )
  assert.deepEqual(t.lines.map((l) => s(l.invoice_discount_share)), ['9.00', '20.00'])
  assert.equal(s(t.discount_total), '39.00')
  assert.equal(s(t.taxable_total), '261.00')
  assert.equal(s(t.tax_total), '8.10')
  assert.equal(s(t.grand_total), '269.10')
})

test('discount shares sum exactly', () => {
  const t = calculate([0, 1, 2].map((i) => line(i, '1', '3.33', '0')), { prices_include_tax: false, invoice_discount: { type: 'amount', value: '1.00' } })
  assert.equal(s(t.lines.reduce((a, l) => a.plus(l.invoice_discount_share), t.lines[0].invoice_discount_share.minus(t.lines[0].invoice_discount_share))), '1.00')
  assert.equal(s(t.grand_total), '8.99')
})

test('discount capped at gross', () => {
  const t = calculate([line(1, '1', '10.00', '0', { type: 'amount', value: '50' })], { prices_include_tax: false })
  assert.equal(s(t.grand_total), '0.00')
})

test('round-off and fractional quantity', () => {
  const t = calculate([line(1, '1.255', '40.00', '5')], { prices_include_tax: false, round_off_total: true })
  assert.equal(s(t.gross_total), '50.20')
  assert.equal(s(t.grand_total), '53.00')
  assert.equal(s(t.round_off), '0.29')
})

test('no float drift', () => {
  const t = calculate([line(1, '3', '0.10', '0'), line(2, '1', '0.20', '0')], { prices_include_tax: false })
  assert.equal(s(t.grand_total), '0.50')
})
