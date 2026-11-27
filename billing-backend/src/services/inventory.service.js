import { badRequest } from '../lib/errors.js'
import { lockStockLevel } from '../data/locks.js'
import { D, plain } from '../lib/money.js'

export { lockStockLevel }

/** Applies a stock change and appends to the stock_movements ledger (inside `tx`). */
export async function applyMovement(tx, { businessId, branchId, product, change, movementType, user, allowNegative, referenceType = null, referenceId = null, note = null }) {
  const level = await lockStockLevel(tx, businessId, branchId, product.id)
  const delta = D(change)
  const newQty = level.quantity.plus(delta)
  if (newQty.lt(0) && !allowNegative) {
    throw badRequest(
      'insufficient_stock',
      `Insufficient stock for '${product.name}' (available ${plain(level.quantity)}, requested ${plain(delta.neg())})`,
    )
  }
  const updated = await tx.stockLevel.update({ where: { id: level.id }, data: { quantity: newQty } })
  await tx.stockMovement.create({
    data: {
      business_id: businessId, branch_id: branchId, product_id: product.id, movement_type: movementType,
      quantity_change: delta, quantity_after: newQty, reference_type: referenceType, reference_id: referenceId,
      note, created_by: user?.id ?? null,
    },
  })
  return updated
}
