// Test harness: runs the real Express app against TEST_DATABASE_URL (PostgreSQL, tables truncated per test)
// or, when TEST_DATABASE_URL is not set, against the in-memory development store.
import 'dotenv/config'

if (process.env.TEST_DATABASE_URL) {
  process.env.DATA_STORE = 'postgres'
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
} else {
  process.env.DATA_STORE = 'memory'
}
process.env.JWT_SECRET_KEY ||= 'test-secret-key-that-is-long-enough-1234567890'
process.env.BCRYPT_ROUNDS = '4'
process.env.CORS_ORIGINS = ''
process.env.LOGIN_RATE_LIMIT = '100000'

const { createApp } = await import('../src/app.js')
const { prisma } = await import('../src/lib/prisma.js')
const { hashPassword } = await import('../src/lib/security.js')

export { prisma }
export const API = '/api/v1'
export const PASSWORD = 'Passw0rd!123'

let server
let base
export async function start() {
  if (server) return
  server = createApp().listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${server.address().port}`
}
export async function stop() {
  await new Promise((r) => server.close(r))
  server = null
  await prisma.$disconnect()
}

const TABLES = [
  'audit_logs', 'payments', 'invoice_items', 'invoices', 'register_sessions', 'invoice_sequences', 'stock_movements',
  'stock_levels', 'customers', 'products', 'categories', 'refresh_tokens', 'users', 'counters', 'branches',
  'business_settings', 'businesses',
]
export async function resetDb() {
  if (prisma.isMemory) await prisma.$reset()
  else await prisma.$executeRawUnsafe(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`)
  await prisma.user.create({
    data: { email: 'admin@test.io', full_name: 'Admin', password_hash: await hashPassword(PASSWORD), role: 'super_admin' },
  })
}

/** fetch wrapper: returns { status, body, headers } */
export async function call(method, path, { headers = {}, json, query } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined)) : ''
  const res = await fetch(base + API + path + qs, {
    method,
    headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  })
  const text = await res.text()
  let body
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: res.status, body, headers: res.headers }
}
export const get = (p, o) => call('GET', p, o)
export const post = (p, json, o = {}) => call('POST', p, { ...o, json })
export const patch = (p, json, o = {}) => call('PATCH', p, { ...o, json })
export const put = (p, json, o = {}) => call('PUT', p, { ...o, json })

export async function login(email, password = PASSWORD) {
  const r = await post('/auth/login', { email, password })
  if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`)
  return { Authorization: `Bearer ${r.body.access_token}` }
}

export async function makeBusiness(adminH, { name = 'Shop', ownerEmail = 'owner@shop.io', type = 'retail', settings } = {}) {
  const r = await post('/admin/businesses', {
    name, business_type: type,
    settings: settings || { currency: 'INR', timezone: 'Asia/Kolkata', require_open_register: false },
    owner: { email: ownerEmail, full_name: 'Owner', password: PASSWORD },
    first_branch: { name: 'Main', code: 'MAIN' },
  }, { headers: adminH })
  if (r.status !== 201) throw new Error(`create business ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}

export async function makeProduct(h, { sku = 'P1', price = '100.00', tax = '18', ...extra } = {}) {
  const r = await post('/products', { name: `Product ${sku}`, sku, price, tax_rate: tax, ...extra }, { headers: h })
  if (r.status !== 201) throw new Error(`create product ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}

export async function addStock(h, productId, qty = '10', branchId = null) {
  const r = await post('/inventory/adjustments', { branch_id: branchId, product_id: productId, movement_type: 'purchase', quantity: qty }, { headers: h })
  if (r.status !== 201) throw new Error(`add stock ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}

/** Retail business with owner logged in. */
export async function shop() {
  const adminH = await login('admin@test.io')
  const business = await makeBusiness(adminH)
  const ownerH = await login('owner@shop.io')
  return { adminH, business, branchId: business.branches[0].id, ownerH }
}
