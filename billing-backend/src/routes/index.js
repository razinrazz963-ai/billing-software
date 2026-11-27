// All /api/v1 routes. Each route: auth/role/module middleware -> validation -> controller.
import { Router } from 'express'
import * as admin from '../controllers/admin.controller.js'
import * as auth from '../controllers/auth.controller.js'
import * as billing from '../controllers/billing.controller.js'
import * as biz from '../controllers/business.controller.js'
import * as catalog from '../controllers/catalog.controller.js'
import * as customers from '../controllers/customers.controller.js'
import * as inventory from '../controllers/inventory.controller.js'
import * as register from '../controllers/register.controller.js'
import * as reports from '../controllers/reports.controller.js'
import { anyBusinessUser, anyUser, catalogEditor, management, ownerOnly, requireModule, superAdmin } from '../middleware/auth.js'
import { env } from '../config/env.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { intParam as id, validate } from '../validators/common.js'
import * as v from '../validators/schemas.js'

const body = (s) => validate(s, 'body')
const query = (s) => validate(s, 'query')

const r = Router()

// ---------- auth ----------
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: env.LOGIN_RATE_LIMIT })
const refreshLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 120 })
r.post('/auth/login', loginLimit, body(v.loginIn), auth.login)
r.post('/auth/refresh', refreshLimit, body(v.refreshIn), auth.refresh)
r.post('/auth/logout', body(v.refreshIn), auth.logout)
r.get('/auth/me', anyUser, auth.me)
r.post('/auth/change-password', anyUser, body(v.changePasswordIn), auth.changePassword)

// ---------- super admin ----------
r.get('/admin/presets', superAdmin, admin.presets)
r.get('/admin/businesses', superAdmin, query(v.businessListQuery), admin.listBusinesses)
r.post('/admin/businesses', superAdmin, body(v.businessCreate), admin.create)
r.get('/admin/businesses/:id', superAdmin, id('id'), admin.getBusiness)
r.patch('/admin/businesses/:id', superAdmin, id('id'), body(v.businessUpdate), admin.updateBusiness)
r.put('/admin/businesses/:id/modules', superAdmin, id('id'), body(v.modulesUpdate), admin.setModules)
r.patch('/admin/businesses/:id/settings', superAdmin, id('id'), body(v.settingsIn), admin.updateSettings)
r.post('/admin/businesses/:id/branches', superAdmin, id('id'), body(v.branchIn), admin.addBranch)
r.get('/admin/businesses/:id/users', superAdmin, id('id'), admin.businessUsers)
r.post('/admin/businesses/:id/owners', superAdmin, id('id'), body(v.ownerIn), admin.addOwner)
r.patch('/admin/users/:id', superAdmin, id('id'), body(v.staffUpdate), admin.updateOwner)

// ---------- business configuration ----------
r.get('/settings', anyBusinessUser, biz.getSettings)
r.patch('/settings', ownerOnly, body(v.settingsIn), biz.updateSettings)
r.get('/branches', anyBusinessUser, biz.listBranches)
r.post('/branches', ownerOnly, body(v.branchIn), biz.addBranch)
r.patch('/branches/:id', ownerOnly, id('id'), body(v.branchUpdate), biz.updateBranch)
r.get('/branches/:id/counters', anyBusinessUser, id('id'), biz.listCounters)
r.post('/branches/:id/counters', management, id('id'), body(v.counterIn), biz.addCounter)
r.patch('/counters/:id', management, id('id'), body(v.counterUpdate), biz.updateCounter)
r.get('/users', management, biz.listStaff)
r.post('/users', management, body(v.staffCreate), biz.createStaff)
r.patch('/users/:id', management, id('id'), body(v.staffUpdate), biz.updateStaff)

// ---------- catalog ----------
r.get('/categories', anyBusinessUser, query(v.categoryQuery), catalog.listCategories)
r.post('/categories', catalogEditor, body(v.categoryIn), catalog.createCategory)
r.patch('/categories/:id', catalogEditor, id('id'), body(v.categoryUpdate), catalog.updateCategory)
r.get('/products', anyBusinessUser, query(v.productQuery), catalog.listProducts)
r.get('/products/lookup', anyBusinessUser, query(v.lookupQuery), catalog.lookupProduct)
r.get('/products/:id', anyBusinessUser, id('id'), catalog.getProduct)
r.post('/products', catalogEditor, body(v.productIn), catalog.createProduct)
r.patch('/products/:id', catalogEditor, id('id'), body(v.productUpdate), catalog.updateProduct)

// ---------- inventory ----------
const invRead = requireModule('inventory')
const invWrite = [...requireModule('inventory'), ...catalogEditor.slice(-1)]
r.get('/inventory/stock', invRead, query(v.stockQuery), inventory.listStock)
r.post('/inventory/adjustments', invWrite, body(v.stockAdjustIn), inventory.adjustStock)
r.get('/inventory/movements', invRead, query(v.movementQuery), inventory.listMovements)

// ---------- customers ----------
const cust = requireModule('customers')
r.get('/customers', cust, query(v.customerQuery), customers.list)
r.get('/customers/:id', cust, id('id'), customers.getOne)
r.post('/customers', cust, body(v.customerIn), customers.create)
r.patch('/customers/:id', cust, id('id'), body(v.customerUpdate), customers.update)

// ---------- billing ----------
r.post('/billing/quote', anyBusinessUser, body(v.quoteIn), billing.quote)
r.post('/billing/checkout', anyBusinessUser, body(v.checkoutIn), billing.checkout)
r.get('/invoices', anyBusinessUser, query(v.invoiceQuery), billing.listInvoices)
r.get('/invoices/:id', anyBusinessUser, id('id'), billing.getInvoice)
r.post('/invoices/:id/payments', anyBusinessUser, id('id'), body(v.addPaymentIn), billing.addPayment)
r.post('/invoices/:id/cancel', management, id('id'), body(v.cancelIn), billing.cancel)

// ---------- register ----------
const reg = requireModule('register')
r.post('/registers/open', reg, body(v.registerOpenIn), register.open)
r.get('/registers', reg, query(v.registerQuery), register.list)
r.get('/registers/:id', reg, id('id'), register.summary)
r.post('/registers/:id/close', reg, id('id'), body(v.registerCloseIn), register.close)

// ---------- reports & audit ----------
const rep = requireModule('reports', 'owner', 'manager')
r.get('/reports/sales', rep, query(v.salesQuery), reports.sales)
r.get('/reports/top-products', rep, query(v.topProductsQuery), reports.topProducts)
r.get('/audit-logs', ownerOnly, query(v.auditQuery), reports.auditLogs)

export default r
