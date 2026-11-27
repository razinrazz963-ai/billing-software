// Sales reports. Day boundaries follow the business timezone.
import { badRequest } from '../lib/errors.js'
import { D, ZERO } from '../lib/money.js'
import { prisma } from '../lib/prisma.js'
import { addDays, daysBetween, localDate, localMidnightUtc, weekday } from '../lib/time.js'

const MAX_RANGE_DAYS = 366

export function utcRange(tz, from, to) {
  if (to < from) throw badRequest('invalid_range', 'date_to must be on or after date_from')
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw badRequest('invalid_range', `Range cannot exceed ${MAX_RANGE_DAYS} days`)
  return { start: localMidnightUtc(from, tz), end: localMidnightUtc(addDays(to, 1), tz) }
}

function bucketStart(d, period) {
  if (period === 'weekly') return addDays(d, -weekday(d))
  if (period === 'monthly') return d.slice(0, 8) + '01'
  return d
}

const empty = (d) => ({ period_start: d, invoice_count: 0, gross_total: ZERO, discount_total: ZERO, tax_total: ZERO, grand_total: ZERO })

export async function salesReport(ctx, { period, from, to, branchId }) {
  const tz = ctx.settings.timezone
  const { start, end } = utcRange(tz, from, to)
  const base = { business_id: ctx.businessId, ...ctx.branchWhere('branch_id', branchId), created_at: { gte: start, lt: end } }

  const rows = await prisma.invoice.findMany({
    where: { ...base, status: 'completed' },
    select: { created_at: true, gross_total: true, discount_total: true, tax_total: true, grand_total: true },
  })
  const buckets = new Map()
  const totals = empty(from)
  for (const r of rows) {
    const key = bucketStart(localDate(r.created_at, tz), period)
    if (!buckets.has(key)) buckets.set(key, empty(key))
    for (const t of [buckets.get(key), totals]) {
      t.invoice_count += 1
      t.gross_total = t.gross_total.plus(r.gross_total)
      t.discount_total = t.discount_total.plus(r.discount_total)
      t.tax_total = t.tax_total.plus(r.tax_total)
      t.grand_total = t.grand_total.plus(r.grand_total)
    }
  }
  const cancelled = await prisma.invoice.count({ where: { ...base, status: 'cancelled' } })
  const pay = await prisma.payment.groupBy({
    by: ['method'],
    where: {
      business_id: ctx.businessId, ...ctx.branchWhere('branch_id', branchId),
      created_at: { gte: start, lt: end }, invoice: { status: 'completed' },
    },
    _sum: { amount: true },
  })
  return {
    period, date_from: from, date_to: to, currency: ctx.settings.currency,
    buckets: [...buckets.keys()].sort().map((k) => buckets.get(k)),
    totals,
    payments_by_method: Object.fromEntries(pay.map((p) => [p.method, D(p._sum.amount ?? 0)])),
    cancelled_count: cancelled,
  }
}

export async function topProducts(ctx, { from, to, branchId, limit }) {
  const { start, end } = utcRange(ctx.settings.timezone, from, to)
  const rows = await prisma.invoiceItem.groupBy({
    by: ['product_id', 'product_name', 'sku'],
    where: {
      business_id: ctx.businessId,
      invoice: { status: 'completed', created_at: { gte: start, lt: end }, ...ctx.branchWhere('branch_id', branchId) },
    },
    _sum: { quantity: true, line_total: true },
    orderBy: { _sum: { line_total: 'desc' } },
    take: limit,
  })
  return rows.map((r) => ({
    product_id: r.product_id, product_name: r.product_name, sku: r.sku,
    quantity: D(r._sum.quantity ?? 0), revenue: D(r._sum.line_total ?? 0),
  }))
}
