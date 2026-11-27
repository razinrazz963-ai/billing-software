// Response shapes from API_CONTRACT.md. Decimals are rendered as fixed-scale strings.
import { m2, q3, r4 } from './money.js'

const iso = (d) => (d ? new Date(d).toISOString() : null)
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]))

export const page = (items, total, limit, offset) => ({ items, total, limit, offset })

export const settingsOut = (s) => ({
  ...pick(s, ['currency', 'currency_decimals', 'timezone', 'tax_label', 'tax_registration_no', 'prices_include_tax']),
  default_tax_rate: r4(s.default_tax_rate),
  round_off_total: s.round_off_total,
  ...pick(s, ['legal_name', 'address', 'phone', 'email', 'logo_url', 'invoice_prefix', 'invoice_footer']),
  payment_methods: s.payment_methods,
  allow_negative_stock: s.allow_negative_stock,
  require_open_register: s.require_open_register,
  max_cashier_discount_percent: r4(s.max_cashier_discount_percent),
  cashier_can_manage_catalog: s.cashier_can_manage_catalog,
})

export const branchOut = (b) => pick(b, ['id', 'business_id', 'name', 'code', 'address', 'phone', 'is_active'])
export const counterOut = (c) => pick(c, ['id', 'branch_id', 'name', 'is_active'])

export const businessOut = (b) => ({
  ...pick(b, ['id', 'name', 'business_type', 'is_active']),
  enabled_modules: b.enabled_modules || [],
  created_at: iso(b.created_at),
})
export const businessDetailOut = (b) => ({
  ...businessOut(b),
  settings: settingsOut(b.settings),
  branches: (b.branches || []).map(branchOut),
})

export const userOut = (u) => ({
  ...pick(u, ['id', 'email', 'full_name', 'role', 'business_id', 'branch_id', 'is_active']),
  last_login_at: iso(u.last_login_at),
})

export const categoryOut = (c) => pick(c, ['id', 'name', 'parent_id', 'is_active'])

export const productOut = (p) => ({
  ...pick(p, ['id', 'name', 'sku', 'barcode', 'category_id', 'description', 'unit']),
  price: m2(p.price),
  cost_price: m2(p.cost_price),
  tax_rate: r4(p.tax_rate),
  ...pick(p, ['track_inventory', 'allow_fractional_qty', 'is_active']),
})

export const stockLevelOut = (lv, p) => ({
  branch_id: lv.branch_id,
  product_id: p.id,
  product_name: p.name,
  sku: p.sku,
  unit: p.unit,
  quantity: q3(lv.quantity),
  reorder_level: q3(lv.reorder_level),
  is_low: lv.reorder_level !== null && lv.reorder_level !== undefined && lv.quantity.lte(lv.reorder_level),
})

export const movementOut = (m) => ({
  ...pick(m, ['id', 'branch_id', 'product_id', 'movement_type']),
  quantity_change: q3(m.quantity_change),
  quantity_after: q3(m.quantity_after),
  ...pick(m, ['reference_type', 'reference_id', 'note', 'created_by']),
  created_at: iso(m.created_at),
})

export const customerOut = (c) => ({
  ...pick(c, ['id', 'name', 'phone', 'email', 'address', 'tax_id', 'notes', 'is_active']),
  created_at: iso(c.created_at),
})

const lineMoney = ['unit_price', 'gross_amount', 'line_discount', 'invoice_discount_share', 'taxable_amount', 'tax_amount', 'line_total']
export const quoteLineOut = (l) => ({
  ...pick(l, ['product_id', 'product_name', 'sku', 'unit']),
  quantity: l.quantity.toString(),
  ...Object.fromEntries(lineMoney.map((k) => [k, m2(l[k])])),
  tax_rate: r4(l.tax_rate),
})

const totalsKeys = ['gross_total', 'discount_total', 'invoice_discount', 'taxable_total', 'tax_total', 'round_off', 'grand_total']

export const quoteOut = (settings, t) => ({
  currency: settings.currency,
  prices_include_tax: settings.prices_include_tax,
  tax_label: settings.tax_label,
  lines: t.lines.map(quoteLineOut),
  ...Object.fromEntries(totalsKeys.map((k) => [k, m2(t[k])])),
})

export const invoiceItemOut = (i) => ({
  ...pick(i, ['id', 'product_id', 'product_name', 'sku', 'unit']),
  quantity: q3(i.quantity),
  ...Object.fromEntries(lineMoney.map((k) => [k, m2(i[k])])),
  tax_rate: r4(i.tax_rate),
})

export const paymentOut = (p) => ({
  ...pick(p, ['id', 'method']),
  amount: m2(p.amount),
  ...pick(p, ['reference', 'register_session_id', 'created_by']),
  created_at: iso(p.created_at),
})

export const invoiceSummaryOut = (inv) => ({
  ...pick(inv, ['id', 'invoice_number', 'branch_id', 'counter_id', 'customer_id', 'status', 'payment_status', 'currency']),
  grand_total: m2(inv.grand_total),
  amount_paid: m2(inv.amount_paid),
  balance_due: m2(inv.balance_due),
  created_by: inv.created_by,
  created_at: iso(inv.created_at),
})

export const invoiceOut = (inv) => ({
  ...invoiceSummaryOut(inv),
  register_session_id: inv.register_session_id,
  prices_include_tax: inv.prices_include_tax,
  tax_label: inv.tax_label,
  ...Object.fromEntries(totalsKeys.map((k) => [k, m2(inv[k])])),
  change_due: m2(inv.change_due),
  notes: inv.notes,
  cancelled_by: inv.cancelled_by,
  cancelled_at: iso(inv.cancelled_at),
  cancel_reason: inv.cancel_reason,
  items: (inv.items || []).map(invoiceItemOut),
  payments: (inv.payments || []).map(paymentOut),
})

export const registerOut = (s) => ({
  ...pick(s, ['id', 'branch_id', 'counter_id', 'status', 'opened_by']),
  opened_at: iso(s.opened_at),
  opening_cash: m2(s.opening_cash),
  closed_by: s.closed_by,
  closed_at: iso(s.closed_at),
  counted_cash: m2(s.counted_cash),
  expected_cash: m2(s.expected_cash),
  cash_difference: m2(s.cash_difference),
  notes: s.notes,
})

export const auditOut = (a) => ({
  ...pick(a, ['id', 'branch_id', 'user_id', 'action', 'entity_type', 'entity_id', 'details']),
  created_at: iso(a.created_at),
})
