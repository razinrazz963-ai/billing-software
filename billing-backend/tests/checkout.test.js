import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { PASSWORD, addStock, get, login, makeProduct, patch, post, resetDb, shop, start, stop } from './helpers.js'

before(start)
after(stop)
let S
beforeEach(async () => {
  await resetDb()
  S = await shop()
})

const checkout = (h, key, json) => post('/billing/checkout', json, { headers: { ...h, 'Idempotency-Key': key } })
async function stockOf(h, pid) {
  const items = (await get('/inventory/stock', { headers: h })).body.items
  return items.find((i) => i.product_id === pid).quantity
}

test('checkout end to end', async () => {
  const h = S.ownerH
  const p1 = await makeProduct(h, { sku: 'A', price: '100.00', tax: '18' })
  const p2 = await makeProduct(h, { sku: 'B', price: '50.00', tax: '5' })
  await addStock(h, p1.id, '10')
  await addStock(h, p2.id, '10')
  const body = {
    branch_id: S.branchId,
    items: [{ product_id: p1.id, quantity: '2' }, { product_id: p2.id, quantity: '1' }],
    payments: [{ method: 'card', amount: '200.00' }, { method: 'cash', amount: '100.00' }],
  }
  const r = await checkout(h, 'e2e-key-001', body)
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const inv = r.body
  assert.equal(inv.grand_total, '288.50')
  assert.equal(inv.tax_total, '38.50')
  assert.equal(inv.change_due, '11.50')
  assert.equal(inv.amount_paid, '288.50')
  assert.equal(inv.balance_due, '0.00')
  assert.equal(inv.payment_status, 'paid')
  assert.equal(inv.invoice_number, 'INV-MAIN-000001')
  assert.deepEqual(Object.fromEntries(inv.payments.map((p) => [p.method, p.amount])), { card: '200.00', cash: '88.50' })
  assert.equal(inv.items[0].quantity, '2.000')
  assert.equal(inv.items[0].tax_rate, '18.0000')
  assert.equal(await stockOf(h, p1.id), '8.000')
  // later price change does not alter the stored invoice
  await patch(`/products/${p1.id}`, { price: '999.00' }, { headers: h })
  assert.equal((await get(`/invoices/${inv.id}`, { headers: h })).body.items[0].unit_price, '100.00')
  const r2 = await checkout(h, 'e2e-key-002', { ...body, payments: [{ method: 'cash', amount: '5000.00' }] })
  assert.equal(r2.status, 201)
  assert.equal(r2.body.invoice_number, 'INV-MAIN-000002')
})

test('client prices are ignored', async () => {
  const h = S.ownerH
  const p = await makeProduct(h, { sku: 'A', price: '100.00', tax: '0' })
  await addStock(h, p.id)
  const r = await checkout(h, 'ignore-key-01', {
    items: [{ product_id: p.id, quantity: '1', price: '1' }], branch_id: S.branchId, grand_total: '1',
    payments: [{ method: 'cash', amount: '100.00' }],
  })
  assert.equal(r.status, 201)
  assert.equal(r.body.grand_total, '100.00')
})

test('duplicate checkout is idempotent', async () => {
  const h = S.ownerH
  const p = await makeProduct(h, { sku: 'A', price: '10.00', tax: '0' })
  await addStock(h, p.id, '5')
  const body = { branch_id: S.branchId, items: [{ product_id: p.id, quantity: '1' }], payments: [{ method: 'cash', amount: '10.00' }] }
  const r1 = await checkout(h, 'dup-key-0001', body)
  const r2 = await checkout(h, 'dup-key-0001', body)
  assert.equal(r1.status, 201)
  assert.equal(r2.status, 200)
  assert.equal(r2.headers.get('idempotent-replay'), 'true')
  assert.equal(r1.body.id, r2.body.id)
  assert.equal(await stockOf(h, p.id), '4.000')
  assert.equal((await get('/invoices', { headers: h })).body.total, 1)
  const r3 = await checkout(h, 'dup-key-0001', { ...body, items: [{ product_id: p.id, quantity: '2' }], payments: [{ method: 'cash', amount: '20.00' }] })
  assert.equal(r3.status, 409)
  assert.equal(r3.body.detail.code, 'idempotency_key_reused')
  assert.equal((await post('/billing/checkout', body, { headers: h })).status, 422)
})

test('concurrent duplicate checkout creates one invoice', async () => {
  const h = S.ownerH
  const p = await makeProduct(h, { sku: 'A', price: '10.00', tax: '0' })
  await addStock(h, p.id, '50')
  const body = { branch_id: S.branchId, items: [{ product_id: p.id, quantity: '1' }], payments: [{ method: 'cash', amount: '10.00' }] }
  const results = await Promise.all([0, 1, 2, 3, 4, 5].map(() => checkout(h, 'race-key-0001', body)))
  const ok = results.filter((r) => r.status === 200 || r.status === 201)
  assert.equal(ok.length, results.length, JSON.stringify(results.map((r) => [r.status, r.body])))
  assert.equal(new Set(ok.map((r) => r.body.id)).size, 1)
  assert.equal((await get('/invoices', { headers: h })).body.total, 1)
  assert.equal(await stockOf(h, p.id), '49.000')
})

test('concurrent different checkouts keep stock and numbering consistent', async () => {
  const h = S.ownerH
  const p = await makeProduct(h, { sku: 'A', price: '10.00', tax: '0' })
  await addStock(h, p.id, '5')
  const body = { branch_id: S.branchId, items: [{ product_id: p.id, quantity: '1' }], payments: [{ method: 'cash', amount: '10.00' }] }
  const results = await Promise.all([...Array(8).keys()].map((i) => checkout(h, `par-key-${String(i).padStart(4, '0')}`, body)))
  const ok = results.filter((r) => r.status === 201)
  const failed = results.filter((r) => r.status === 400)
  assert.equal(ok.length, 5)
  assert.equal(failed.length, 3)
  assert.ok(failed.every((r) => r.body.detail.code === 'insufficient_stock'))
  assert.equal(new Set(ok.map((r) => r.body.invoice_number)).size, 5)
  assert.equal(await stockOf(h, p.id), '0.000')
})

test('insufficient stock rolls back everything', async () => {
  const h = S.ownerH
  const p1 = await makeProduct(h, { sku: 'A', price: '10.00', tax: '0' })
  const p2 = await makeProduct(h, { sku: 'B', price: '10.00', tax: '0' })
  await addStock(h, p1.id, '5')
  await addStock(h, p2.id, '1')
  const r = await checkout(h, 'nostock-key-1', {
    branch_id: S.branchId, items: [{ product_id: p1.id, quantity: '2' }, { product_id: p2.id, quantity: '3' }],
    payments: [{ method: 'cash', amount: '50.00' }],
  })
  assert.equal(r.status, 400)
  assert.equal(r.body.detail.code, 'insufficient_stock')
  assert.equal(await stockOf(h, p1.id), '5.000')
  assert.equal((await get('/invoices', { headers: h })).body.total, 0)
})

test('payment rules', async () => {
  const h = S.ownerH
  const p = await makeProduct(h, { sku: 'A', price: '100.00', tax: '0' })
  await addStock(h, p.id, '10')
  const base = { branch_id: S.branchId, items: [{ product_id: p.id, quantity: '1' }] }
  assert.equal((await checkout(h, 'pay-key-0001', { ...base, payments: [{ method: 'card', amount: '150.00' }] })).body.detail.code, 'overpayment')
  assert.equal((await checkout(h, 'pay-key-0002', { ...base, payments: [{ method: 'bitcoin', amount: '100.00' }] })).body.detail.code, 'invalid_payment_method')
  assert.equal((await checkout(h, 'pay-key-0003', { ...base, payments: [{ method: 'cash', amount: '40.00' }] })).body.detail.code, 'customer_required')
  const c = (await post('/customers', { name: 'Ravi' }, { headers: h })).body
  const inv = (await checkout(h, 'pay-key-0004', { ...base, customer_id: c.id, payments: [{ method: 'cash', amount: '40.00' }] })).body
  assert.equal(inv.payment_status, 'partial')
  assert.equal(inv.balance_due, '60.00')
  assert.equal((await post(`/invoices/${inv.id}/payments`, { method: 'upi', amount: '70.00' }, { headers: h })).body.detail.code, 'overpayment')
  const r = await post(`/invoices/${inv.id}/payments`, { method: 'upi', amount: '60.00' }, { headers: h })
  assert.equal(r.status, 201)
  assert.equal(r.body.payment_status, 'paid')
  assert.equal(r.body.payments.length, 2)
})

test('cashier discount limit', async () => {
  const oh = S.ownerH
  await post('/users', { email: 'c@shop.io', full_name: 'C', password: PASSWORD, role: 'cashier', branch_id: S.branchId }, { headers: oh })
  const ch = await login('c@shop.io')
  const p = await makeProduct(oh, { sku: 'A', price: '100.00', tax: '0' })
  await addStock(oh, p.id)
  const items = [{ product_id: p.id, quantity: '1', discount: { type: 'percent', value: '25' } }]
  const r = await post('/billing/quote', { items }, { headers: ch })
  assert.equal(r.status, 403)
  assert.equal(r.body.detail.code, 'discount_limit_exceeded')
  assert.equal(r.body.detail.message, 'Discount 25.00% exceeds cashier limit of 10%')
  const r2 = await post('/billing/quote', { items }, { headers: oh })
  assert.equal(r2.status, 200)
  assert.equal(r2.body.grand_total, '75.00')
})

test('cancel restores stock and keeps invoice', async () => {
  const h = S.ownerH
  const p = await makeProduct(h, { sku: 'A', price: '10.00', tax: '0' })
  await addStock(h, p.id, '5')
  const inv = (await checkout(h, 'cancel-key-01', { branch_id: S.branchId, items: [{ product_id: p.id, quantity: '3' }], payments: [{ method: 'cash', amount: '30.00' }] })).body
  assert.equal(await stockOf(h, p.id), '2.000')
  const r = await post(`/invoices/${inv.id}/cancel`, { reason: 'wrong items' }, { headers: h })
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'cancelled')
  assert.equal(await stockOf(h, p.id), '5.000')
  assert.equal((await post(`/invoices/${inv.id}/cancel`, { reason: 'again' }, { headers: h })).status, 400)
  assert.equal((await get(`/invoices/${inv.id}`, { headers: h })).status, 200)
})

test('register flow and reports', async () => {
  const h = S.ownerH
  await patch('/settings', { require_open_register: true }, { headers: h })
  const counter = (await get(`/branches/${S.branchId}/counters`, { headers: h })).body[0]
  const p = await makeProduct(h, { sku: 'A', price: '100.00', tax: '0' })
  await addStock(h, p.id)
  const body = { branch_id: S.branchId, counter_id: counter.id, items: [{ product_id: p.id, quantity: '1' }], payments: [{ method: 'cash', amount: '150.00' }] }
  assert.equal((await checkout(h, 'reg-key-0001', body)).body.detail.code, 'register_not_open')
  const s = await post('/registers/open', { counter_id: counter.id, opening_cash: '500.00' }, { headers: h })
  assert.equal(s.status, 201)
  assert.equal((await post('/registers/open', { counter_id: counter.id, opening_cash: '1.00' }, { headers: h })).status, 409)
  assert.equal((await checkout(h, 'reg-key-0002', body)).status, 201)
  assert.equal((await checkout(h, 'reg-key-0003', { ...body, payments: [{ method: 'card', amount: '100.00' }] })).status, 201)
  const out = (await post(`/registers/${s.body.id}/close`, { counted_cash: '590.00' }, { headers: h })).body
  assert.equal(out.expected_cash, '600.00')
  assert.equal(out.session.cash_difference, '-10.00')
  assert.deepEqual(out.payments_by_method, { cash: '100.00', card: '100.00' })
  const rep = (await get('/reports/sales', { headers: h })).body
  assert.equal(rep.totals.invoice_count, 2)
  assert.equal(rep.totals.grand_total, '200.00')
  const top = (await get('/reports/top-products', { headers: h })).body
  assert.equal(top[0].quantity, '2.000')
})
