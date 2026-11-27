// Request schemas (mirror the original Pydantic models; unknown fields are stripped).
import { z } from 'zod'
import { BUSINESS_TYPES, MODULES } from '../core/features.js'
import {
  decimal, email, id, money, opt, page, positiveMoney, qBool, qDate, qId, qInt, qStr, qty, rate, signedQty, str, timezone,
} from './common.js'

// ---------- auth ----------
export const loginIn = z.object({ email: str(3, 255), password: str(1, 128) })
export const refreshIn = z.object({ refresh_token: z.string() })
export const changePasswordIn = z.object({ current_password: z.string(), new_password: str(8, 128) })

// ---------- settings / tenant ----------
const paymentMethods = z
  .array(z.string())
  .min(1)
  .transform((list, ctx) => {
    const out = []
    for (let m of list) {
      m = m.trim().toLowerCase()
      if (!m || m.length > 30 || !/^[a-z0-9_]+$/.test(m)) {
        ctx.addIssue({ code: 'custom', message: 'Payment method keys must be alphanumeric/underscore, max 30 chars' })
        return z.NEVER
      }
      if (!out.includes(m)) out.push(m)
    }
    return out
  })

export const settingsIn = z.object({
  currency: opt(z.string().regex(/^[A-Z]{3}$/)),
  currency_decimals: opt(z.number().int().min(0).max(2)),
  timezone: opt(timezone()),
  tax_label: opt(z.string().max(20)),
  tax_registration_no: opt(z.string().max(50)),
  prices_include_tax: opt(z.boolean()),
  default_tax_rate: opt(rate()),
  round_off_total: opt(z.boolean()),
  legal_name: opt(z.string().max(200)),
  address: opt(z.string()),
  phone: opt(z.string().max(30)),
  email: opt(z.string().max(200)),
  logo_url: opt(z.string().max(500)),
  invoice_prefix: opt(z.string().min(1).max(20).regex(/^[A-Za-z0-9/_-]+$/)),
  invoice_footer: opt(z.string()),
  payment_methods: opt(paymentMethods),
  allow_negative_stock: opt(z.boolean()),
  require_open_register: opt(z.boolean()),
  max_cashier_discount_percent: opt(rate()),
  cashier_can_manage_catalog: opt(z.boolean()),
})

export const ownerIn = z.object({ email: email(), full_name: str(1, 200), password: str(8, 128) })

export const branchIn = z.object({
  name: str(1, 200),
  code: z.string().min(1).max(20).regex(/^[A-Za-z0-9_-]+$/),
  address: opt(z.string()),
  phone: opt(z.string().max(30)),
})
export const branchUpdate = z.object({
  name: opt(str(1, 200)), address: opt(z.string()), phone: opt(z.string().max(30)), is_active: opt(z.boolean()),
})
export const counterIn = z.object({ name: str(1, 100) })
export const counterUpdate = z.object({ name: opt(str(1, 100)), is_active: opt(z.boolean()) })

export const businessCreate = z.object({
  name: str(1, 200),
  business_type: z.enum(BUSINESS_TYPES),
  enabled_modules: opt(z.array(z.enum(MODULES))),
  settings: opt(settingsIn),
  owner: ownerIn,
  first_branch: branchIn,
})
export const businessUpdate = z.object({
  name: opt(str(1, 200)), business_type: opt(z.enum(BUSINESS_TYPES)), is_active: opt(z.boolean()),
})
export const modulesUpdate = z.object({ enabled_modules: z.array(z.enum(MODULES)) })
export const businessListQuery = z.object({ q: qStr(), is_active: qBool(undefined), ...page(50, 200) })

export const staffCreate = z.object({
  email: email(), full_name: str(1, 200), password: str(8, 128),
  role: z.enum(['super_admin', 'owner', 'manager', 'cashier']), branch_id: opt(id()),
})
export const staffUpdate = z.object({
  full_name: opt(str(1, 200)), branch_id: opt(id()), is_active: opt(z.boolean()), password: opt(str(8, 128)),
})

// ---------- catalog ----------
export const categoryIn = z.object({ name: str(1, 150), parent_id: opt(id()) })
export const categoryUpdate = z.object({ name: opt(str(1, 150)), parent_id: opt(id()), is_active: opt(z.boolean()) })
export const categoryQuery = z.object({ include_inactive: qBool(false) })

const productFields = {
  name: str(1, 200),
  sku: str(1, 64),
  barcode: opt(z.string().max(64)),
  category_id: opt(id()),
  description: opt(z.string()),
  unit: str(1, 20),
  price: money(),
  cost_price: opt(money()),
  tax_rate: opt(rate()),
  track_inventory: z.boolean(),
  allow_fractional_qty: z.boolean(),
}
export const productIn = z.object({
  ...productFields,
  unit: productFields.unit.default('pcs'),
  track_inventory: z.boolean().default(true),
  allow_fractional_qty: z.boolean().default(false),
})
export const productUpdate = z.object({
  name: opt(productFields.name), sku: opt(productFields.sku), barcode: productFields.barcode,
  category_id: productFields.category_id, description: productFields.description, unit: opt(productFields.unit),
  price: opt(money()), cost_price: productFields.cost_price, tax_rate: opt(rate()),
  track_inventory: opt(z.boolean()), allow_fractional_qty: opt(z.boolean()), is_active: opt(z.boolean()),
})
export const productQuery = z.object({
  q: qStr(), category_id: qId(), include_inactive: qBool(false), ...page(50, 500),
})
export const lookupQuery = z.object({ code: z.string().min(1).max(64) })

// ---------- inventory ----------
export const stockAdjustIn = z.object({
  branch_id: opt(id()),
  product_id: id(),
  movement_type: z.enum(['opening', 'purchase', 'adjustment', 'wastage']),
  quantity: signedQty(),
  note: opt(z.string().max(500)),
  reorder_level: opt(signedQty()),
})
export const stockQuery = z.object({ branch_id: qId(), q: qStr(), low_only: qBool(false), ...page(100, 500) })
export const movementQuery = z.object({ branch_id: qId(), product_id: qId(), ...page(100, 500) })

// ---------- customers ----------
const customerFields = {
  phone: opt(z.string().max(30).regex(/^[0-9+\-\s()]{3,30}$/)),
  email: opt(z.string().max(255).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/)),
  address: opt(z.string()),
  tax_id: opt(z.string().max(50)),
  notes: opt(z.string()),
}
export const customerIn = z.object({ name: str(1, 200), ...customerFields })
export const customerUpdate = z.object({ name: opt(str(1, 200)), ...customerFields, is_active: opt(z.boolean()) })
export const customerQuery = z.object({ q: qStr(), ...page(50, 200) })

// ---------- billing ----------
export const discountIn = z
  .object({ type: z.enum(['percent', 'amount']), value: decimal({ dp: 4, min: 0 }) })
  .refine((d) => d.type !== 'percent' || Number(d.value) <= 100, { message: 'Percent discount cannot exceed 100' })

const cartItem = z.object({ product_id: id(), quantity: qty(), discount: opt(discountIn) })
export const paymentIn = z.object({ method: str(1, 30), amount: positiveMoney(), reference: opt(z.string().max(100)) })

export const quoteIn = z.object({
  branch_id: opt(id()),
  items: z.array(cartItem).min(1).max(500),
  invoice_discount: opt(discountIn),
})
export const checkoutIn = quoteIn.extend({
  counter_id: opt(id()),
  customer_id: opt(id()),
  payments: z.array(paymentIn).max(20).default([]),
  notes: opt(z.string().max(1000)),
})
export const addPaymentIn = paymentIn.extend({ counter_id: opt(id()) })
export const cancelIn = z.object({ reason: str(3, 500) })
export const invoiceQuery = z.object({
  branch_id: qId(), customer_id: qId(), status: qStr(20), payment_status: qStr(20), invoice_number: qStr(50),
  date_from: qDate(), date_to: qDate(), ...page(50, 200),
})

// ---------- register ----------
export const registerOpenIn = z.object({ counter_id: id(), opening_cash: money(), notes: opt(z.string().max(500)) })
export const registerCloseIn = z.object({ counted_cash: money(), notes: opt(z.string().max(500)) })
export const registerQuery = z.object({ branch_id: qId(), counter_id: qId(), status: qStr(10), ...page(50, 200) })

// ---------- reports ----------
export const salesQuery = z.object({
  period: z.enum(['daily', 'weekly', 'monthly']).default('daily'), date_from: qDate(), date_to: qDate(), branch_id: qId(),
})
export const topProductsQuery = z.object({
  date_from: qDate(), date_to: qDate(), branch_id: qId(), limit: qInt(10, { min: 1, max: 100 }),
})
export const auditQuery = z.object({ action: qStr(60), entity_type: qStr(40), entity_id: qId(), ...page(100, 500) })
