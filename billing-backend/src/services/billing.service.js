// Checkout, payments and cancellation. Each mutating function runs in ONE database transaction.
import crypto from 'node:crypto'
import { ROLES } from '../core/features.js'
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js'
import { D, HUNDRED, ZERO, isWhole, plain, sum, min } from '../lib/money.js'
import { isUniqueViolation, prisma } from '../lib/prisma.js'
import { sha256 } from '../lib/security.js'
import { lockRow, nextInvoiceSequence } from '../data/locks.js'
import { record } from './audit.service.js'
import { applyMovement } from './inventory.service.js'
import { calculate } from './pricing.service.js'

const TX_OPTS = { maxWait: 10000, timeout: 20000 }
const withDetail = { items: { orderBy: { id: 'asc' } }, payments: { orderBy: { id: 'asc' } } }

async function loadProducts(ctx, ids, db = prisma) {
  const unique = [...new Set(ids)]
  const rows = await db.product.findMany({ where: { business_id: ctx.businessId, id: { in: unique }, is_active: true } })
  const found = new Map(rows.map((p) => [p.id, p]))
  const missing = unique.filter((x) => !found.has(x)).sort((a, b) => a - b)
  if (missing.length) throw badRequest('product_unavailable', `Products not found or inactive: [${missing.join(', ')}]`)
  return found
}

/** Server-side pricing of a cart (no writes). Returns { totals, products }. */
export async function priceCart(ctx, data) {
  const s = ctx.settings
  const hasDiscount = !!data.invoice_discount || data.items.some((i) => i.discount)
  if (hasDiscount) ctx.requireModule('discounts')
  const products = await loadProducts(ctx, data.items.map((i) => i.product_id))
  const lines = data.items.map((item) => {
    const p = products.get(item.product_id)
    if (!p.allow_fractional_qty && !isWhole(item.quantity)) throw badRequest('fractional_quantity', `'${p.name}' must be sold in whole units`)
    return {
      product_id: p.id, product_name: p.name, sku: p.sku, unit: p.unit, quantity: item.quantity,
      unit_price: p.price, tax_rate: p.tax_rate, discount: item.discount || null,
    }
  })
  const totals = calculate(lines, {
    prices_include_tax: s.prices_include_tax, decimals: s.currency_decimals,
    invoice_discount: data.invoice_discount || null, round_off_total: s.round_off_total,
  })
  if (hasDiscount && ctx.role === ROLES.CASHIER && totals.gross_total.gt(0)) {
    const pct = totals.discount_total.mul(HUNDRED).div(totals.gross_total)
    if (pct.gt(s.max_cashier_discount_percent)) {
      throw forbidden(
        `Discount ${pct.toFixed(2)}% exceeds cashier limit of ${plain(s.max_cashier_discount_percent)}%`,
        'discount_limit_exceeded',
      )
    }
  }
  return { totals, products }
}

function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

const findByKey = (db, businessId, key) =>
  db.invoice.findFirst({ where: { business_id: businessId, idempotency_key: key }, include: withDetail })

async function resolveRegister(ctx, branch, counterId, db = prisma) {
  let counter = null
  let session = null
  if (counterId !== undefined && counterId !== null) {
    counter = await db.counter.findFirst({ where: { id: counterId, branch_id: branch.id, business_id: ctx.businessId } })
    if (!counter || !counter.is_active) throw badRequest('invalid_counter', 'Counter not found or inactive in this branch')
    session = await db.registerSession.findFirst({ where: { counter_id: counter.id, status: 'open' } })
  }
  if (ctx.settings.require_open_register && ctx.hasModule('register') && !session) {
    throw badRequest('register_not_open', 'Open a register session on this counter before billing')
  }
  return { counter, session }
}

function validateMethods(ctx, methods) {
  const allowed = new Set(Array.isArray(ctx.settings.payment_methods) ? ctx.settings.payment_methods : [])
  const bad = methods.filter((m) => !allowed.has(m))
  if (bad.length) throw badRequest('invalid_payment_method', `Payment method(s) not enabled: [${bad.map((b) => `'${b}'`).join(', ')}]`)
}

/** Atomically increments the branch's invoice sequence (row-locked by UPDATE). */
async function nextInvoiceNumber(tx, prefix, branch) {
  const n = await nextInvoiceSequence(tx, branch.id)
  return `${prefix}-${branch.code}-${String(n).padStart(6, '0')}`
}

const paymentStatus = (paid, total) => (paid.gte(total) ? 'paid' : paid.gt(0) ? 'partial' : 'unpaid')

/** Returns { invoice, created }. Replays with the same key + body return the original invoice. */
export async function checkout(ctx, data, idempotencyKey) {
  const reqHash = sha256(stableStringify(data))
  const replay = async () => {
    const existing = await findByKey(prisma, ctx.businessId, idempotencyKey)
    if (!existing) return null
    if (existing.request_hash !== reqHash) throw conflict('idempotency_key_reused', 'Idempotency-Key was already used with a different request')
    return { invoice: existing, created: false }
  }
  const prior = await replay()
  if (prior) return prior

  const s = ctx.settings
  const branch = await ctx.getBranch(data.branch_id)
  if (!branch.is_active) throw badRequest('branch_inactive', 'Branch is inactive')
  const { counter, session } = await resolveRegister(ctx, branch, data.counter_id)

  if (data.customer_id !== undefined && data.customer_id !== null) {
    ctx.requireModule('customers')
    const cust = await prisma.customer.findFirst({ where: { id: data.customer_id, business_id: ctx.businessId } })
    if (!cust || !cust.is_active) throw badRequest('invalid_customer', 'Customer not found')
  }

  const { totals, products } = await priceCart(ctx, data)

  // ---- payments ----
  validateMethods(ctx, data.payments.map((p) => p.method))
  const tendered = sum(data.payments.map((p) => D(p.amount)))
  const cashTendered = sum(data.payments.filter((p) => p.method === 'cash').map((p) => D(p.amount)))
  let changeDue = ZERO
  let applied = data.payments.map((p) => ({ method: p.method, amount: D(p.amount), reference: p.reference ?? null }))
  if (tendered.gt(totals.grand_total)) {
    changeDue = tendered.minus(totals.grand_total)
    if (changeDue.gte(cashTendered)) throw badRequest('overpayment', 'Payments exceed the total; only cash can be overpaid (change returned)')
    let remaining = changeDue
    for (let i = applied.length - 1; i >= 0; i--) {
      if (applied[i].method === 'cash' && remaining.gt(0)) {
        const take = min(applied[i].amount, remaining)
        applied[i] = { ...applied[i], amount: applied[i].amount.minus(take) }
        remaining = remaining.minus(take)
      }
    }
    applied = applied.filter((a) => a.amount.gt(0))
  }
  const amountPaid = min(tendered, totals.grand_total)
  const balance = totals.grand_total.minus(amountPaid)
  if (balance.gt(0) && (data.customer_id === undefined || data.customer_id === null)) {
    throw badRequest('customer_required', 'A customer is required for unpaid or partially paid invoices')
  }

  const qtyByProduct = new Map()
  for (const line of totals.lines) qtyByProduct.set(line.product_id, (qtyByProduct.get(line.product_id) || ZERO).plus(line.quantity))
  const trackStock = ctx.hasModule('inventory')

  try {
    const invoiceId = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.create({
        data: {
          business_id: ctx.businessId, branch_id: branch.id, counter_id: counter?.id ?? null,
          register_session_id: session?.id ?? null, customer_id: data.customer_id ?? null,
          invoice_number: `PENDING-${crypto.randomUUID()}`, status: 'completed',
          payment_status: paymentStatus(amountPaid, totals.grand_total),
          currency: s.currency, prices_include_tax: s.prices_include_tax, tax_label: s.tax_label,
          gross_total: totals.gross_total, discount_total: totals.discount_total, invoice_discount: totals.invoice_discount,
          taxable_total: totals.taxable_total, tax_total: totals.tax_total, round_off: totals.round_off,
          grand_total: totals.grand_total, amount_paid: amountPaid, change_due: changeDue, balance_due: balance,
          notes: data.notes ?? null, idempotency_key: idempotencyKey, request_hash: reqHash, created_by: ctx.user.id,
        },
      })

      // stock: lock rows in product-id order to avoid deadlocks
      if (trackStock) {
        for (const pid of [...qtyByProduct.keys()].sort((a, b) => a - b)) {
          const p = products.get(pid)
          if (!p.track_inventory) continue
          await applyMovement(tx, {
            businessId: ctx.businessId, branchId: branch.id, product: p, change: qtyByProduct.get(pid).neg(),
            movementType: 'sale', user: ctx.user, allowNegative: s.allow_negative_stock,
            referenceType: 'invoice', referenceId: invoice.id,
          })
        }
      }

      await tx.invoiceItem.createMany({
        data: totals.lines.map((l) => ({
          invoice_id: invoice.id, business_id: ctx.businessId, product_id: l.product_id, product_name: l.product_name,
          sku: l.sku, unit: l.unit, quantity: l.quantity, unit_price: l.unit_price, gross_amount: l.gross_amount,
          line_discount: l.line_discount, invoice_discount_share: l.invoice_discount_share, taxable_amount: l.taxable_amount,
          tax_rate: l.tax_rate, tax_amount: l.tax_amount, line_total: l.line_total,
        })),
      })
      for (const a of applied) {
        await tx.payment.create({
          data: {
            invoice_id: invoice.id, business_id: ctx.businessId, branch_id: branch.id,
            register_session_id: session?.id ?? null, method: a.method, amount: a.amount, reference: a.reference,
            created_by: ctx.user.id,
          },
        })
      }

      // sequence lock taken last to keep the per-branch critical section short
      const number = await nextInvoiceNumber(tx, s.invoice_prefix, branch)
      await tx.invoice.update({ where: { id: invoice.id }, data: { invoice_number: number } })
      await record(tx, ctx.user, 'invoice.created', 'invoice', invoice.id,
        { invoice_number: number, grand_total: totals.grand_total.toFixed(2) }, { branchId: branch.id })
      return invoice.id
    }, TX_OPTS)
    return { invoice: await getInvoice(ctx, invoiceId), created: true }
  } catch (e) {
    // a concurrent request with the same idempotency key won the race
    if (isUniqueViolation(e)) {
      const r = await replay()
      if (r) return r
    }
    throw e
  }
}

export async function getInvoice(ctx, invoiceId, { tx = prisma, forUpdate = false } = {}) {
  if (forUpdate) await lockRow(tx, 'invoice', { id: invoiceId, business_id: ctx.businessId })
  const inv = await tx.invoice.findFirst({
    where: { id: invoiceId, business_id: ctx.businessId, ...ctx.branchWhere('branch_id') },
    include: withDetail,
  })
  if (!inv) throw notFound('Invoice')
  return inv
}

export async function addPayment(ctx, invoiceId, data) {
  await prisma.$transaction(async (tx) => {
    const inv = await getInvoice(ctx, invoiceId, { tx, forUpdate: true })
    if (inv.status !== 'completed') throw badRequest('invalid_status', 'Payments can only be added to completed invoices')
    if (inv.balance_due.lte(0)) throw badRequest('already_paid', 'Invoice is already fully paid')
    const amount = D(data.amount)
    if (amount.gt(inv.balance_due)) throw badRequest('overpayment', `Amount exceeds balance due (${inv.balance_due.toFixed(2)})`)
    validateMethods(ctx, [data.method])
    const branch = await ctx.getBranch(inv.branch_id, tx)
    const { session } = await resolveRegister(ctx, branch, data.counter_id, tx)
    await tx.payment.create({
      data: {
        invoice_id: inv.id, business_id: ctx.businessId, branch_id: inv.branch_id, register_session_id: session?.id ?? null,
        method: data.method, amount, reference: data.reference ?? null, created_by: ctx.user.id,
      },
    })
    const paid = inv.amount_paid.plus(amount)
    await tx.invoice.update({
      where: { id: inv.id },
      data: { amount_paid: paid, balance_due: inv.grand_total.minus(paid), payment_status: paymentStatus(paid, inv.grand_total) },
    })
    await record(tx, ctx.user, 'invoice.payment_added', 'invoice', inv.id, { method: data.method, amount: amount.toFixed(2) }, { branchId: inv.branch_id })
  }, TX_OPTS)
  return getInvoice(ctx, invoiceId)
}

/** Voids an invoice (never deletes it) and restores tracked stock. */
export async function cancelInvoice(ctx, invoiceId, reason) {
  await prisma.$transaction(async (tx) => {
    const inv = await getInvoice(ctx, invoiceId, { tx, forUpdate: true })
    if (inv.status !== 'completed') throw badRequest('invalid_status', 'Only completed invoices can be cancelled')
    if (ctx.hasModule('inventory')) {
      const qty = new Map()
      for (const it of inv.items) if (it.product_id !== null) qty.set(it.product_id, (qty.get(it.product_id) || ZERO).plus(it.quantity))
      const products = new Map((await tx.product.findMany({ where: { id: { in: [...qty.keys()] } } })).map((p) => [p.id, p]))
      for (const pid of [...qty.keys()].sort((a, b) => a - b)) {
        const p = products.get(pid)
        if (!p || !p.track_inventory) continue
        await applyMovement(tx, {
          businessId: ctx.businessId, branchId: inv.branch_id, product: p, change: qty.get(pid), movementType: 'cancellation',
          user: ctx.user, allowNegative: true, referenceType: 'invoice', referenceId: inv.id, note: reason,
        })
      }
    }
    await tx.invoice.update({
      where: { id: inv.id },
      data: { status: 'cancelled', cancelled_by: ctx.user.id, cancelled_at: new Date(), cancel_reason: reason },
    })
    await record(tx, ctx.user, 'invoice.cancelled', 'invoice', inv.id, { invoice_number: inv.invoice_number, reason }, { branchId: inv.branch_id })
  }, TX_OPTS)
  return getInvoice(ctx, invoiceId)
}
