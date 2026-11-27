import { conflict, notFound } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { customerOut, page } from '../lib/serialize.js'
import { record } from '../services/audit.service.js'

async function get(ctx, id) {
  const c = await prisma.customer.findFirst({ where: { id, business_id: ctx.businessId } })
  if (!c) throw notFound('Customer')
  return c
}

async function phoneFree(ctx, phone, excludeId) {
  if (!phone) return
  const where = { business_id: ctx.businessId, phone }
  if (excludeId) where.id = { not: excludeId }
  if (await prisma.customer.findFirst({ where, select: { id: true } })) throw conflict('phone_exists', 'A customer with this phone already exists')
}

export async function list(req, res) {
  const { q, limit, offset } = req.valid.query
  const where = { business_id: req.ctx.businessId }
  if (q) {
    where.OR = ['name', 'phone', 'email'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' } }))
  }
  const [total, rows] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({ where, orderBy: { name: 'asc' }, take: limit, skip: offset }),
  ])
  res.json(page(rows.map(customerOut), total, limit, offset))
}

export async function getOne(req, res) {
  res.json(customerOut(await get(req.ctx, req.params.id)))
}

export async function create(req, res) {
  const d = req.valid.body
  await phoneFree(req.ctx, d.phone)
  const c = await prisma.customer.create({
    data: {
      business_id: req.ctx.businessId, name: d.name, phone: d.phone ?? null, email: d.email ?? null,
      address: d.address ?? null, tax_id: d.tax_id ?? null, notes: d.notes ?? null,
    },
  })
  await record(null, req.ctx.user, 'customer.created', 'customer', c.id)
  res.status(201).json(customerOut(c))
}

export async function update(req, res) {
  const c = await get(req.ctx, req.params.id)
  const changes = req.valid.body
  await phoneFree(req.ctx, changes.phone, c.id)
  const data = {}
  for (const [k, v] of Object.entries(changes)) {
    if (v !== null && v !== undefined) data[k] = v
    else if (!['name', 'is_active'].includes(k)) data[k] = null
  }
  const updated = await prisma.customer.update({ where: { id: c.id }, data })
  await record(null, req.ctx.user, 'customer.updated', 'customer', c.id, { fields: Object.keys(changes).sort() })
  res.json(customerOut(updated))
}
