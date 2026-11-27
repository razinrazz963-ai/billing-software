import { badRequest, notFound } from '../lib/errors.js'
import { D, isWhole } from '../lib/money.js'
import { lowStockIds } from '../data/locks.js'
import { prisma } from '../lib/prisma.js'
import { movementOut, page, stockLevelOut } from '../lib/serialize.js'
import { record } from '../services/audit.service.js'
import { applyMovement, lockStockLevel } from '../services/inventory.service.js'

export async function listStock(req, res) {
  const { branch_id, q, low_only, limit, offset } = req.valid.query
  const branch = await req.ctx.getBranch(branch_id)
  const where = { business_id: req.ctx.businessId, branch_id: branch.id }
  if (q) where.product = { OR: [{ name: { contains: q, mode: 'insensitive' } }, { sku: { contains: q, mode: 'insensitive' } }] }
  if (low_only) {
    // column-to-column comparison (quantity <= reorder_level)
    where.id = { in: await lowStockIds(branch.id) }
  }
  const [total, rows] = await Promise.all([
    prisma.stockLevel.count({ where }),
    prisma.stockLevel.findMany({ where, include: { product: true }, orderBy: { product: { name: 'asc' } }, take: limit, skip: offset }),
  ])
  res.json(page(rows.map((lv) => stockLevelOut(lv, lv.product)), total, limit, offset))
}

export async function adjustStock(req, res) {
  const d = req.valid.body
  const branch = await req.ctx.getBranch(d.branch_id)
  const p = await prisma.product.findFirst({ where: { id: d.product_id, business_id: req.ctx.businessId } })
  if (!p) throw notFound('Product')
  if (!p.track_inventory) throw badRequest('not_tracked', 'Inventory is not tracked for this product')
  const qty = D(d.quantity)
  const hasReorder = d.reorder_level !== undefined && d.reorder_level !== null
  if (qty.isZero() && !hasReorder) throw badRequest('invalid_quantity', 'Quantity cannot be zero')
  if (['opening', 'purchase'].includes(d.movement_type) && qty.lte(0)) throw badRequest('invalid_quantity', `${d.movement_type} quantity must be positive`)
  if (d.movement_type === 'wastage' && qty.gte(0)) throw badRequest('invalid_quantity', 'wastage quantity must be negative')
  if (!p.allow_fractional_qty && !isWhole(qty)) throw badRequest('fractional_quantity', 'This product uses whole units')

  const level = await prisma.$transaction(async (tx) => {
    let lv = qty.isZero()
      ? await lockStockLevel(tx, req.ctx.businessId, branch.id, p.id)
      : await applyMovement(tx, {
          businessId: req.ctx.businessId, branchId: branch.id, product: p, change: qty, movementType: d.movement_type,
          user: req.ctx.user, allowNegative: req.ctx.settings.allow_negative_stock, referenceType: 'manual', note: d.note ?? null,
        })
    if (hasReorder) lv = await tx.stockLevel.update({ where: { id: lv.id }, data: { reorder_level: d.reorder_level } })
    await record(tx, req.ctx.user, 'stock.adjusted', 'product', p.id,
      { type: d.movement_type, quantity: d.quantity, note: d.note ?? null }, { branchId: branch.id })
    return lv
  })
  res.status(201).json(stockLevelOut(level, p))
}

export async function listMovements(req, res) {
  const { branch_id, product_id, limit, offset } = req.valid.query
  const where = { business_id: req.ctx.businessId, ...req.ctx.branchWhere('branch_id', branch_id) }
  if (product_id) where.product_id = product_id
  const [total, rows] = await Promise.all([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({ where, orderBy: { id: 'desc' }, take: limit, skip: offset }),
  ])
  res.json(page(rows.map(movementOut), total, limit, offset))
}
