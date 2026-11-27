import { m2, q3 } from '../lib/money.js'
import { prisma } from '../lib/prisma.js'
import { auditOut, page } from '../lib/serialize.js'
import { localDate } from '../lib/time.js'
import * as reports from '../services/reports.service.js'

const today = (ctx) => localDate(new Date(), ctx.settings.timezone)

const bucketOut = (b) => ({
  period_start: b.period_start, invoice_count: b.invoice_count, gross_total: m2(b.gross_total),
  discount_total: m2(b.discount_total), tax_total: m2(b.tax_total), grand_total: m2(b.grand_total),
})

/** Completed-invoice totals bucketed by local day / ISO week (Monday) / month. Defaults to today. */
export async function sales(req, res) {
  const { period, date_from, date_to, branch_id } = req.valid.query
  const to = date_to || today(req.ctx)
  const from = date_from || to
  const r = await reports.salesReport(req.ctx, { period, from, to, branchId: branch_id })
  res.json({
    ...r,
    buckets: r.buckets.map(bucketOut),
    totals: bucketOut(r.totals),
    payments_by_method: Object.fromEntries(Object.entries(r.payments_by_method).map(([k, v]) => [k, m2(v)])),
  })
}

export async function topProducts(req, res) {
  const { date_from, date_to, branch_id, limit } = req.valid.query
  const to = date_to || today(req.ctx)
  const from = date_from || to
  const rows = await reports.topProducts(req.ctx, { from, to, branchId: branch_id, limit })
  res.json(rows.map((r) => ({ ...r, quantity: q3(r.quantity), revenue: m2(r.revenue) })))
}

export async function auditLogs(req, res) {
  const { action, entity_type, entity_id, limit, offset } = req.valid.query
  const where = { business_id: req.ctx.businessId }
  if (action) where.action = action
  if (entity_type) where.entity_type = entity_type
  if (entity_id) where.entity_id = entity_id
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, take: limit, skip: offset }),
  ])
  res.json(page(rows.map(auditOut), total, limit, offset))
}
