import { ValidationError } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { invoiceOut, invoiceSummaryOut, page, quoteOut } from '../lib/serialize.js'
import { addDays, localMidnightUtc } from '../lib/time.js'
import * as billing from '../services/billing.service.js'

/** Server-side price calculation for a cart, without saving anything. */
export async function quote(req, res) {
  const { totals } = await billing.priceCart(req.ctx, req.valid.body)
  res.json(quoteOut(req.ctx.settings, totals))
}

/**
 * Atomically creates the invoice, records payments and deducts stock.
 * A replay with the same Idempotency-Key and body returns the original invoice with HTTP 200.
 */
export async function checkout(req, res) {
  const key = req.get('Idempotency-Key')
  if (!key || key.length < 8 || key.length > 100) {
    throw new ValidationError([{ loc: ['header', 'Idempotency-Key'], msg: 'Idempotency-Key header (8-100 chars) is required', type: 'missing' }])
  }
  const { invoice, created } = await billing.checkout(req.ctx, req.valid.body, key)
  if (!created) res.set('Idempotent-Replay', 'true')
  res.status(created ? 201 : 200).json(invoiceOut(invoice))
}

export async function listInvoices(req, res) {
  const q = req.valid.query
  const tz = req.ctx.settings.timezone
  const where = { business_id: req.ctx.businessId, ...req.ctx.branchWhere('branch_id', q.branch_id) }
  if (q.customer_id) where.customer_id = q.customer_id
  if (q.status) where.status = q.status
  if (q.payment_status) where.payment_status = q.payment_status
  if (q.invoice_number) where.invoice_number = q.invoice_number
  if (q.date_from || q.date_to) {
    where.created_at = {}
    if (q.date_from) where.created_at.gte = localMidnightUtc(q.date_from, tz)
    if (q.date_to) where.created_at.lt = localMidnightUtc(addDays(q.date_to, 1), tz)
  }
  const [total, rows] = await Promise.all([
    prisma.invoice.count({ where }),
    prisma.invoice.findMany({ where, orderBy: { id: 'desc' }, take: q.limit, skip: q.offset }),
  ])
  res.json(page(rows.map(invoiceSummaryOut), total, q.limit, q.offset))
}

export async function getInvoice(req, res) {
  res.json(invoiceOut(await billing.getInvoice(req.ctx, req.params.id)))
}

/** Record an additional payment against an invoice's outstanding balance. */
export async function addPayment(req, res) {
  res.status(201).json(invoiceOut(await billing.addPayment(req.ctx, req.params.id, req.valid.body)))
}

/** Void an invoice. The record is kept with status 'cancelled' and tracked stock is restored. */
export async function cancel(req, res) {
  res.json(invoiceOut(await billing.cancelInvoice(req.ctx, req.params.id, req.valid.body.reason)))
}
