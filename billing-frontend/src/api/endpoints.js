// Thin wrappers over the endpoints documented in billing-backend/API_CONTRACT.md. Do not add endpoints that are not there.
import { api } from './client'

const d = (p) => p.then((r) => r.data)
const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined))

export const Auth = {
  login: (email, password) => d(api.post('/auth/login', { email, password })),
  logout: (refresh_token) => d(api.post('/auth/logout', { refresh_token })),
  me: () => d(api.get('/auth/me')),
  changePassword: (body) => d(api.post('/auth/change-password', body)),
}

export const Admin = {
  presets: () => d(api.get('/admin/presets')),
  businesses: (params) => d(api.get('/admin/businesses', { params: clean(params) })),
  business: (id) => d(api.get(`/admin/businesses/${id}`)),
  createBusiness: (body) => d(api.post('/admin/businesses', body)),
  updateBusiness: (id, body) => d(api.patch(`/admin/businesses/${id}`, body)),
  setModules: (id, enabled_modules) => d(api.put(`/admin/businesses/${id}/modules`, { enabled_modules })),
  updateSettings: (id, body) => d(api.patch(`/admin/businesses/${id}/settings`, body)),
  addBranch: (id, body) => d(api.post(`/admin/businesses/${id}/branches`, body)),
  users: (id) => d(api.get(`/admin/businesses/${id}/users`)),
  addOwner: (id, body) => d(api.post(`/admin/businesses/${id}/owners`, body)),
  updateUser: (userId, body) => d(api.patch(`/admin/users/${userId}`, body)),
}

export const Biz = {
  settings: () => d(api.get('/settings')),
  updateSettings: (body) => d(api.patch('/settings', body)),
  branches: () => d(api.get('/branches')),
  createBranch: (body) => d(api.post('/branches', body)),
  updateBranch: (id, body) => d(api.patch(`/branches/${id}`, body)),
  counters: (branchId) => d(api.get(`/branches/${branchId}/counters`)),
  createCounter: (branchId, body) => d(api.post(`/branches/${branchId}/counters`, body)),
  updateCounter: (id, body) => d(api.patch(`/counters/${id}`, body)),
  users: () => d(api.get('/users')),
  createUser: (body) => d(api.post('/users', body)),
  updateUser: (id, body) => d(api.patch(`/users/${id}`, body)),
}

export const Catalog = {
  categories: (include_inactive = false) => d(api.get('/categories', { params: { include_inactive } })),
  createCategory: (body) => d(api.post('/categories', body)),
  updateCategory: (id, body) => d(api.patch(`/categories/${id}`, body)),
  products: (params, config) => d(api.get('/products', { params: clean(params), ...config })),
  lookup: (code) => d(api.get('/products/lookup', { params: { code } })),
  product: (id) => d(api.get(`/products/${id}`)),
  createProduct: (body) => d(api.post('/products', body)),
  updateProduct: (id, body) => d(api.patch(`/products/${id}`, body)),
}

export const Inventory = {
  stock: (params) => d(api.get('/inventory/stock', { params: clean(params) })),
  adjust: (body) => d(api.post('/inventory/adjustments', body)),
  movements: (params) => d(api.get('/inventory/movements', { params: clean(params) })),
}

export const Customers = {
  list: (params, config) => d(api.get('/customers', { params: clean(params), ...config })),
  get: (id) => d(api.get(`/customers/${id}`)),
  create: (body) => d(api.post('/customers', body)),
  update: (id, body) => d(api.patch(`/customers/${id}`, body)),
}

export const Billing = {
  quote: (body, config) => d(api.post('/billing/quote', body, config)),
  checkout: (body, idempotencyKey) =>
    d(api.post('/billing/checkout', body, { headers: { 'Idempotency-Key': idempotencyKey }, timeout: 30000 })),
  invoices: (params) => d(api.get('/invoices', { params: clean(params) })),
  invoice: (id) => d(api.get(`/invoices/${id}`)),
  addPayment: (id, body) => d(api.post(`/invoices/${id}/payments`, body)),
  cancel: (id, reason) => d(api.post(`/invoices/${id}/cancel`, { reason })),
}

export const Registers = {
  open: (body) => d(api.post('/registers/open', body)),
  list: (params) => d(api.get('/registers', { params: clean(params) })),
  summary: (id) => d(api.get(`/registers/${id}`)),
  close: (id, body) => d(api.post(`/registers/${id}/close`, body)),
}

export const Reports = {
  sales: (params) => d(api.get('/reports/sales', { params: clean(params) })),
  topProducts: (params) => d(api.get('/reports/top-products', { params: clean(params) })),
  auditLogs: (params) => d(api.get('/audit-logs', { params: clean(params) })),
}
