import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { PASSWORD, get, login, patch, post, put, resetDb, shop, start, stop } from './helpers.js'

before(start)
after(stop)
let S
beforeEach(async () => {
  await resetDb()
  S = await shop()
})

test('login and me', async () => {
  const r = await get('/auth/me', { headers: S.ownerH })
  assert.equal(r.status, 200)
  assert.equal(r.body.role, 'owner')
  assert.ok(r.body.enabled_modules.includes('inventory'))
  assert.equal(r.body.business_type, 'retail')
})

test('wrong password and unknown email', async () => {
  assert.equal((await post('/auth/login', { email: 'owner@shop.io', password: 'nope' })).status, 401)
  assert.equal((await post('/auth/login', { email: 'ghost@x.io', password: 'nope' })).status, 401)
})

test('requires token', async () => {
  assert.equal((await get('/products')).status, 401)
  assert.equal((await get('/products', { headers: { Authorization: 'Bearer not-a-jwt' } })).status, 401)
})

test('refresh rotation and reuse detection', async () => {
  const r = await post('/auth/login', { email: 'owner@shop.io', password: PASSWORD })
  const rt = r.body.refresh_token
  const r2 = await post('/auth/refresh', { refresh_token: rt })
  assert.equal(r2.status, 200)
  const newRt = r2.body.refresh_token
  assert.equal((await post('/auth/refresh', { refresh_token: rt })).status, 401)
  assert.equal((await post('/auth/refresh', { refresh_token: newRt })).status, 401) // family revoked
})

test('refresh token is not accepted as access token', async () => {
  const r = await post('/auth/login', { email: 'owner@shop.io', password: PASSWORD })
  assert.equal((await get('/auth/me', { headers: { Authorization: `Bearer ${r.body.refresh_token}` } })).status, 401)
})

test('role enforcement', async () => {
  assert.equal((await get('/admin/businesses', { headers: S.ownerH })).status, 403)
  const c = await post('/users', { email: 'cash@shop.io', full_name: 'C', password: PASSWORD, role: 'cashier', branch_id: S.branchId }, { headers: S.ownerH })
  assert.equal(c.status, 201)
  const ch = await login('cash@shop.io')
  assert.equal((await get('/reports/sales', { headers: ch })).status, 403)
  assert.equal((await post('/invoices/1/cancel', { reason: 'nope' }, { headers: ch })).status, 403)
  const o2 = await post('/users', { email: 'o2@shop.io', full_name: 'O', password: PASSWORD, role: 'owner', branch_id: S.branchId }, { headers: S.ownerH })
  assert.equal(o2.status, 403)
})

test('deactivated business is blocked', async () => {
  const bid = S.business.id
  assert.equal((await patch(`/admin/businesses/${bid}`, { is_active: false }, { headers: S.adminH })).status, 200)
  const r = await get('/products', { headers: S.ownerH })
  assert.equal(r.status, 403)
  assert.equal(r.body.detail.code, 'business_inactive')
  assert.equal((await post('/auth/login', { email: 'owner@shop.io', password: PASSWORD })).status, 403)
})

test('disabled module is blocked', async () => {
  await put(`/admin/businesses/${S.business.id}/modules`, { enabled_modules: ['reports'] }, { headers: S.adminH })
  const r = await get('/customers', { headers: S.ownerH })
  assert.equal(r.status, 403)
  assert.equal(r.body.detail.code, 'module_disabled')
})

test('validation errors use 422 detail list', async () => {
  const r = await post('/products', { name: '', sku: 'a', price: '1.999' }, { headers: S.ownerH })
  assert.equal(r.status, 422)
  assert.ok(Array.isArray(r.body.detail))
  assert.ok(r.body.detail.some((d) => d.loc.includes('price')))
})

test('cashier catalog permission follows the business setting', async () => {
  await post('/users', { email: 'cash@shop.io', full_name: 'C', password: PASSWORD, role: 'cashier', branch_id: S.branchId }, { headers: S.ownerH })
  const ch = await login('cash@shop.io')
  assert.equal((await get('/settings', { headers: ch })).body.cashier_can_manage_catalog, true)
  const cat = await post('/categories', { name: 'Snacks' }, { headers: ch })
  assert.equal(cat.status, 201)
  const p = await post('/products', { name: 'Chips', sku: 'CH1', price: '20.00', category_id: cat.body.id }, { headers: ch })
  assert.equal(p.status, 201)
  assert.equal((await patch(`/products/${p.body.id}`, { price: '25.00' }, { headers: ch })).body.price, '25.00')
  assert.equal((await post('/inventory/adjustments', { product_id: p.body.id, movement_type: 'opening', quantity: '10' }, { headers: ch })).status, 201)
  // owner turns it off
  assert.equal((await patch('/settings', { cashier_can_manage_catalog: false }, { headers: S.ownerH })).status, 200)
  const r = await post('/products', { name: 'Biscuit', sku: 'B1', price: '10.00' }, { headers: ch })
  assert.equal(r.status, 403)
  assert.equal(r.body.detail.code, 'catalog_edit_disabled')
  assert.equal((await patch(`/products/${p.body.id}`, { price: '1.00' }, { headers: ch })).status, 403)
  assert.equal((await post('/inventory/adjustments', { product_id: p.body.id, movement_type: 'purchase', quantity: '1' }, { headers: ch })).status, 403)
  assert.equal((await post('/categories', { name: 'X' }, { headers: ch })).status, 403)
  // cashier still cannot change settings
  assert.equal((await patch('/settings', { cashier_can_manage_catalog: true }, { headers: ch })).status, 403)
})
