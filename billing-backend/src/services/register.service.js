import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js'
import { D, ZERO } from '../lib/money.js'
import { prisma } from '../lib/prisma.js'
import { lockRow } from '../data/locks.js'
import { record } from './audit.service.js'

export async function getSession(ctx, sessionId, { tx = prisma, forUpdate = false } = {}) {
  if (forUpdate) await lockRow(tx, 'registerSession', { id: sessionId, business_id: ctx.businessId })
  const s = await tx.registerSession.findFirst({ where: { id: sessionId, business_id: ctx.businessId, ...ctx.branchWhere('branch_id') } })
  if (!s) throw notFound('Register session')
  return s
}

export async function openSession(ctx, { counter_id, opening_cash, notes }) {
  const counter = await prisma.counter.findFirst({ where: { id: counter_id, business_id: ctx.businessId } })
  if (!counter) throw notFound('Counter')
  await ctx.getBranch(counter.branch_id) // enforces branch access
  if (!counter.is_active) throw badRequest('invalid_counter', 'Counter is inactive')
  return prisma.$transaction(async (tx) => {
    // lock the counter row so only one session can be opened at a time per counter
    await lockRow(tx, 'counter', { id: counter.id })
    const existing = await tx.registerSession.findFirst({ where: { counter_id: counter.id, status: 'open' } })
    if (existing) throw conflict('register_already_open', `Counter already has open session ${existing.id}`)
    const s = await tx.registerSession.create({
      data: {
        business_id: ctx.businessId, branch_id: counter.branch_id, counter_id: counter.id,
        opened_by: ctx.user.id, opening_cash: D(opening_cash), notes: notes ?? null,
      },
    })
    await record(tx, ctx.user, 'register.opened', 'register_session', s.id, { opening_cash: D(opening_cash).toFixed(2) }, { branchId: s.branch_id })
    return s
  })
}

export async function summarize(ctx, s, db = prisma) {
  const byMethodRows = await db.payment.groupBy({
    by: ['method'],
    where: { register_session_id: s.id, invoice: { status: 'completed' } },
    _sum: { amount: true },
  })
  const byMethod = Object.fromEntries(byMethodRows.map((r) => [r.method, D(r._sum.amount ?? 0)]))
  const agg = await db.invoice.aggregate({
    where: { register_session_id: s.id, status: 'completed' },
    _count: { id: true },
    _sum: { grand_total: true, change_due: true },
  })
  const expected = D(s.opening_cash).plus(byMethod.cash || ZERO)
  return {
    session: s,
    invoice_count: agg._count.id,
    sales_total: D(agg._sum.grand_total ?? 0),
    payments_by_method: byMethod,
    cash_change_given: D(agg._sum.change_due ?? 0),
    expected_cash: expected,
  }
}

export async function closeSession(ctx, sessionId, { counted_cash, notes }) {
  const closed = await prisma.$transaction(async (tx) => {
    const s = await getSession(ctx, sessionId, { tx, forUpdate: true })
    if (s.status !== 'open') throw badRequest('register_closed', 'Session is already closed')
    if (ctx.role === 'cashier' && s.opened_by !== ctx.user.id) throw forbidden('Cashiers can only close sessions they opened')
    const summary = await summarize(ctx, s, tx)
    const counted = D(counted_cash)
    const updated = await tx.registerSession.update({
      where: { id: s.id },
      data: {
        status: 'closed', closed_by: ctx.user.id, closed_at: new Date(), counted_cash: counted,
        expected_cash: summary.expected_cash, cash_difference: counted.minus(summary.expected_cash),
        notes: notes ? (s.notes ? `${s.notes}\n${notes}` : notes) : s.notes,
      },
    })
    await record(tx, ctx.user, 'register.closed', 'register_session', s.id, {
      counted_cash: counted.toFixed(2), expected_cash: summary.expected_cash.toFixed(2),
      difference: counted.minus(summary.expected_cash).toFixed(2),
    }, { branchId: s.branch_id })
    return updated
  })
  return summarize(ctx, closed)
}
