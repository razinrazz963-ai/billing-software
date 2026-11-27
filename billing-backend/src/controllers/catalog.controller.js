import { badRequest, conflict, notFound } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { categoryOut, page, productOut } from '../lib/serialize.js'
import { auditChanges, record } from '../services/audit.service.js'

async function category(ctx, id) {
  const c = await prisma.category.findFirst({ where: { id, business_id: ctx.businessId } })
  if (!c) throw notFound('Category')
  return c
}

async function product(ctx, id) {
  const p = await prisma.product.findFirst({ where: { id, business_id: ctx.businessId } })
  if (!p) throw notFound('Product')
  return p
}

// ---------- categories ----------
export async function listCategories(req, res) {
  const where = { business_id: req.ctx.businessId }
  if (!req.valid.query.include_inactive) where.is_active = true
  const rows = await prisma.category.findMany({ where, orderBy: { name: 'asc' } })
  res.json(rows.map(categoryOut))
}

export async function createCategory(req, res) {
  const { name, parent_id } = req.valid.body
  if (parent_id) await category(req.ctx, parent_id)
  if (await prisma.category.findFirst({ where: { business_id: req.ctx.businessId, name } })) {
    throw conflict('category_exists', 'Category name already exists')
  }
  const c = await prisma.category.create({ data: { business_id: req.ctx.businessId, name, parent_id: parent_id ?? null } })
  await record(null, req.ctx.user, 'category.created', 'category', c.id, { name: c.name })
  res.status(201).json(categoryOut(c))
}

export async function updateCategory(req, res) {
  const c = await category(req.ctx, req.params.id)
  const changes = req.valid.body
  const data = {}
  if ('parent_id' in changes) {
    if (changes.parent_id !== null && changes.parent_id !== undefined) {
      if (changes.parent_id === c.id) throw badRequest('invalid_parent', 'Category cannot be its own parent')
      await category(req.ctx, changes.parent_id)
    }
    data.parent_id = changes.parent_id ?? null
  }
  if (changes.name && changes.name !== c.name) {
    if (await prisma.category.findFirst({ where: { business_id: req.ctx.businessId, name: changes.name } })) {
      throw conflict('category_exists', 'Category name already exists')
    }
    data.name = changes.name
  }
  if (changes.is_active !== undefined && changes.is_active !== null) data.is_active = changes.is_active
  const updated = await prisma.category.update({ where: { id: c.id }, data })
  await record(null, req.ctx.user, 'category.updated', 'category', c.id, auditChanges(changes))
  res.json(categoryOut(updated))
}

// ---------- products ----------
async function checkUnique(ctx, sku, barcode, excludeId) {
  for (const [field, val] of [['sku', sku], ['barcode', barcode]]) {
    if (!val) continue
    const where = { business_id: ctx.businessId, [field]: val }
    if (excludeId) where.id = { not: excludeId }
    if (await prisma.product.findFirst({ where, select: { id: true } })) {
      throw conflict(`${field}_exists`, `A product with this ${field} already exists`)
    }
  }
}

export async function listProducts(req, res) {
  const { q, category_id, include_inactive, limit, offset } = req.valid.query
  const where = { business_id: req.ctx.businessId }
  if (!include_inactive) where.is_active = true
  if (category_id) where.category_id = category_id
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { sku: { contains: q, mode: 'insensitive' } },
      { barcode: q },
    ]
  }
  const [total, items] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({ where, orderBy: { name: 'asc' }, take: limit, skip: offset }),
  ])
  res.json(page(items.map(productOut), total, limit, offset))
}

/** Exact barcode match first, then SKU. Intended for scanner-driven billing. */
export async function lookupProduct(req, res) {
  const { code } = req.valid.query
  for (const field of ['barcode', 'sku']) {
    const p = await prisma.product.findFirst({ where: { business_id: req.ctx.businessId, [field]: code, is_active: true } })
    if (p) return res.json(productOut(p))
  }
  throw notFound('Product')
}

export async function getProduct(req, res) {
  res.json(productOut(await product(req.ctx, req.params.id)))
}

export async function createProduct(req, res) {
  const d = req.valid.body
  if (d.category_id) await category(req.ctx, d.category_id)
  await checkUnique(req.ctx, d.sku, d.barcode)
  const p = await prisma.product.create({
    data: {
      business_id: req.ctx.businessId, name: d.name, sku: d.sku, barcode: d.barcode || null, category_id: d.category_id ?? null,
      description: d.description ?? null, unit: d.unit, price: d.price, cost_price: d.cost_price ?? null,
      tax_rate: d.tax_rate ?? req.ctx.settings.default_tax_rate, track_inventory: d.track_inventory,
      allow_fractional_qty: d.allow_fractional_qty,
    },
  })
  await record(null, req.ctx.user, 'product.created', 'product', p.id, { sku: p.sku, price: p.price.toFixed(2) })
  res.status(201).json(productOut(p))
}

const NULLABLE = new Set(['category_id', 'barcode', 'description', 'cost_price'])

export async function updateProduct(req, res) {
  const p = await product(req.ctx, req.params.id)
  const changes = req.valid.body
  if (changes.category_id) await category(req.ctx, changes.category_id)
  await checkUnique(req.ctx, changes.sku, changes.barcode, p.id)
  const data = {}
  const before = {}
  for (const [k, v] of Object.entries(changes)) {
    before[k] = p[k] === null ? 'None' : String(p[k])
    if (v !== null && v !== undefined) data[k] = k === 'barcode' && v === '' ? null : v
    else if (NULLABLE.has(k)) data[k] = null
  }
  const updated = await prisma.product.update({ where: { id: p.id }, data })
  await record(null, req.ctx.user, 'product.updated', 'product', p.id, { before, after: auditChanges(changes) })
  res.json(productOut(updated))
}
