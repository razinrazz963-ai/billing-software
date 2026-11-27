/*
 * Storage-specific primitives used by the services (row locks, sequences).
 * PostgreSQL: SELECT ... FOR UPDATE / atomic UPDATE ... RETURNING.
 * Memory (development only): transactions are already serialized by the store's mutex.
 */
import { prisma } from '../lib/prisma.js'

const TABLES = { invoice: 'invoices', registerSession: 'register_sessions', counter: 'counters', refreshToken: 'refresh_tokens' }

/** Lock one row for the rest of the transaction. Returns true if the row exists. */
export async function lockRow(tx, model, where) {
  if (tx.isMemory) return !!(await tx[model].findFirst({ where, select: { id: true } }))
  const table = TABLES[model]
  if (!table) throw new Error(`lockRow: unsupported model ${model}`)
  const row = await tx[model].findFirst({ where, select: { id: true } })
  if (!row) return false
  await tx.$queryRawUnsafe(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, row.id)
  return true
}

/** Fetch (creating if absent) and lock the stock row for a product in a branch. */
export async function lockStockLevel(tx, businessId, branchId, productId) {
  if (tx.isMemory) {
    const found = await tx.stockLevel.findFirst({ where: { branch_id: branchId, product_id: productId } })
    return found || tx.stockLevel.create({ data: { business_id: businessId, branch_id: branchId, product_id: productId, quantity: 0 } })
  }
  await tx.$executeRaw`
    INSERT INTO stock_levels (business_id, branch_id, product_id, quantity, updated_at)
    VALUES (${businessId}, ${branchId}, ${productId}, 0, now())
    ON CONFLICT (branch_id, product_id) DO NOTHING`
  const rows = await tx.$queryRaw`
    SELECT id FROM stock_levels WHERE branch_id = ${branchId} AND product_id = ${productId} FOR UPDATE`
  return tx.stockLevel.findUnique({ where: { id: rows[0].id } })
}

/** Atomically take the next invoice number for a branch. */
export async function nextInvoiceSequence(tx, branchId) {
  if (tx.isMemory) {
    let seq = await tx.invoiceSequence.findFirst({ where: { branch_id: branchId } })
    if (!seq) seq = await tx.invoiceSequence.create({ data: { branch_id: branchId, next_number: 1 } })
    await tx.invoiceSequence.update({ where: { id: seq.id }, data: { next_number: seq.next_number + 1 } })
    return seq.next_number
  }
  await tx.$executeRaw`INSERT INTO invoice_sequences (branch_id, next_number) VALUES (${branchId}, 1) ON CONFLICT (branch_id) DO NOTHING`
  const rows = await tx.$queryRaw`
    UPDATE invoice_sequences SET next_number = next_number + 1 WHERE branch_id = ${branchId} RETURNING next_number - 1 AS n`
  return Number(rows[0].n)
}

/** Ids of stock rows at or below their reorder level in a branch. */
export async function lowStockIds(branchId) {
  if (prisma.isMemory) {
    const rows = await prisma.stockLevel.findMany({ where: { branch_id: branchId, reorder_level: { not: null } } })
    return rows.filter((r) => r.quantity.lte(r.reorder_level)).map((r) => r.id)
  }
  const rows = await prisma.$queryRaw`
    SELECT id FROM stock_levels WHERE branch_id = ${branchId} AND reorder_level IS NOT NULL AND quantity <= reorder_level`
  return rows.map((r) => r.id)
}
