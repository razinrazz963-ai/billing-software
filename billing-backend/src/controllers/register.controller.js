import { m2 } from '../lib/money.js'
import { prisma } from '../lib/prisma.js'
import { page, registerOut } from '../lib/serialize.js'
import * as svc from '../services/register.service.js'

const summaryOut = (s) => ({
  session: registerOut(s.session),
  invoice_count: s.invoice_count,
  sales_total: m2(s.sales_total),
  payments_by_method: Object.fromEntries(Object.entries(s.payments_by_method).map(([k, v]) => [k, m2(v)])),
  cash_change_given: m2(s.cash_change_given),
  expected_cash: m2(s.expected_cash),
})

export async function open(req, res) {
  res.status(201).json(registerOut(await svc.openSession(req.ctx, req.valid.body)))
}

export async function list(req, res) {
  const { branch_id, counter_id, status, limit, offset } = req.valid.query
  const where = { business_id: req.ctx.businessId, ...req.ctx.branchWhere('branch_id', branch_id) }
  if (counter_id) where.counter_id = counter_id
  if (status) where.status = status
  const [total, rows] = await Promise.all([
    prisma.registerSession.count({ where }),
    prisma.registerSession.findMany({ where, orderBy: { id: 'desc' }, take: limit, skip: offset }),
  ])
  res.json(page(rows.map(registerOut), total, limit, offset))
}

export async function summary(req, res) {
  res.json(summaryOut(await svc.summarize(req.ctx, await svc.getSession(req.ctx, req.params.id))))
}

export async function close(req, res) {
  res.json(summaryOut(await svc.closeSession(req.ctx, req.params.id, req.valid.body)))
}
