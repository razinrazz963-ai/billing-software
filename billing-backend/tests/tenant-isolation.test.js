import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { PASSWORD, addStock, get, login, makeBusiness, makeProduct, patch, post, resetDb, start, stop } from './helpers.js'

before(start)
after(stop)
beforeEach(resetDb)

const checkout = (h, key, json) => post('/billing/checkout', json, { headers: { ...h, 'Idempotency-Key': key } })

test('cross-tenant reads and writes are blocked', async () => {
  const adminH = await login('admin@test.io')
  const a = await makeBusiness(adminH, { name: 'A', ownerEmail: 'a@a.io' })
  const b = await makeBusiness(adminH, { name: 'B', ownerEmail: 'b@b.io' })
  const ah = await login('a@a.io')
  const bh = await login('b@b.io')
  const pa = await makeProduct(ah, { sku: 'A1' })
  await addStock(ah, pa.id)
  const ca = (await post('/customers', { name: 'Cust A', phone: '9999' }, { headers: ah })).body
  const inv = (await checkout(ah, 'key-a-0001', {
    items: [{ product_id: pa.id, quantity: '1' }], branch_id: a.branches[0].id, payments: [{ method: 'cash', amount: '118.00' }],
  })).body
  assert.ok(inv.id)

  // B cannot see A's data
  assert.equal((await get(`/products/${pa.id}`, { headers: bh })).status, 404)
  assert.equal((await get('/products', { headers: bh })).body.total, 0)
  assert.equal((await get(`/customers/${ca.id}`, { headers: bh })).status, 404)
  assert.equal((await get(`/invoices/${inv.id}`, { headers: bh })).status, 404)
  assert.equal((await get('/invoices', { headers: bh })).body.total, 0)
  assert.equal((await get('/products/lookup', { headers: bh, query: { code: 'A1' } })).status, 404)

  // B cannot modify A's data
  assert.equal((await patch(`/products/${pa.id}`, { price: '1.00' }, { headers: bh })).status, 404)
  assert.equal((await post(`/invoices/${inv.id}/cancel`, { reason: 'hack' }, { headers: bh })).status, 404)
  assert.equal((await post('/inventory/adjustments', { product_id: pa.id, movement_type: 'purchase', quantity: '5', branch_id: b.branches[0].id }, { headers: bh })).status, 404)

  // B cannot use A's branch or product in a checkout
  let r = await checkout(bh, 'key-b-0001', { items: [{ product_id: pa.id, quantity: '1' }], branch_id: a.branches[0].id, payments: [{ method: 'cash', amount: '118.00' }] })
  assert.equal(r.status, 404)
  r = await checkout(bh, 'key-b-0002', { items: [{ product_id: pa.id, quantity: '1' }], branch_id: b.branches[0].id, payments: [{ method: 'cash', amount: '118.00' }] })
  assert.equal(r.status, 400)
  assert.equal(r.body.detail.code, 'product_unavailable')

  // same idempotency key in another tenant is independent; same SKU allowed in another tenant
  const pb = await makeProduct(bh, { sku: 'A1' })
  await addStock(bh, pb.id)
  r = await checkout(bh, 'key-a-0001', { items: [{ product_id: pb.id, quantity: '1' }], branch_id: b.branches[0].id, payments: [{ method: 'cash', amount: '118.00' }] })
  assert.equal(r.status, 201)

  assert.equal((await get(`/products/${pa.id}`, { headers: ah })).body.price, '100.00')
})

test('branch scoping for cashier', async () => {
  const adminH = await login('admin@test.io')
  const biz = await makeBusiness(adminH)
  const oh = await login('owner@shop.io')
  const mainId = biz.branches[0].id
  const b2 = (await post('/branches', { name: 'Second', code: 'SEC' }, { headers: oh })).body
  await post('/users', { email: 'c1@shop.io', full_name: 'C1', password: PASSWORD, role: 'cashier', branch_id: mainId }, { headers: oh })
  const ch = await login('c1@shop.io')
  const p = await makeProduct(oh, { sku: 'X' })
  await addStock(oh, p.id, '10', b2.id)
  const inv = (await checkout(oh, 'owner-b2-01', { items: [{ product_id: p.id, quantity: '1' }], branch_id: b2.id, payments: [{ method: 'card', amount: '118.00' }] })).body

  const branches = (await get('/branches', { headers: ch })).body
  assert.deepEqual(branches.map((x) => x.id), [mainId])
  assert.equal((await get(`/invoices/${inv.id}`, { headers: ch })).status, 404)
  assert.equal((await get('/invoices', { headers: ch })).body.total, 0)
  assert.equal((await get('/inventory/stock', { headers: ch, query: { branch_id: b2.id } })).status, 403)
  const r = await checkout(ch, 'cash-b2-01', { items: [{ product_id: p.id, quantity: '1' }], branch_id: b2.id, payments: [{ method: 'cash', amount: '118.00' }] })
  assert.equal(r.status, 403)
  // owner must pick a branch once there are several
  const r2 = await checkout(oh, 'owner-nob-01', { items: [{ product_id: p.id, quantity: '1' }], payments: [{ method: 'cash', amount: '118.00' }] })
  assert.equal(r2.body.detail.code, 'branch_required')
})

test('manager cannot manage other branch staff', async () => {
  const adminH = await login('admin@test.io')
  const biz = await makeBusiness(adminH)
  const oh = await login('owner@shop.io')
  const b2 = (await post('/branches', { name: 'Second', code: 'SEC' }, { headers: oh })).body
  await post('/users', { email: 'm@shop.io', full_name: 'M', password: PASSWORD, role: 'manager', branch_id: biz.branches[0].id }, { headers: oh })
  const other = (await post('/users', { email: 'c2@shop.io', full_name: 'C2', password: PASSWORD, role: 'cashier', branch_id: b2.id }, { headers: oh })).body
  const mh = await login('m@shop.io')
  assert.equal((await patch(`/users/${other.id}`, { is_active: false }, { headers: mh })).status, 403)
  assert.equal((await post('/users', { email: 'c3@shop.io', full_name: 'C3', password: PASSWORD, role: 'cashier', branch_id: b2.id }, { headers: mh })).status, 403)
})
