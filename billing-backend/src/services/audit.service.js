import { prisma } from '../lib/prisma.js'

/** Writes an audit entry. Pass the transaction client `db` so it commits atomically with the change. */
export function record(db, user, action, entityType, entityId = null, details = null, { businessId, branchId } = {}) {
  return (db || prisma).auditLog.create({
    data: {
      business_id: businessId !== undefined ? businessId : user?.business_id ?? null,
      branch_id: branchId ?? null,
      user_id: user?.id ?? null,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details: details ?? undefined,
    },
  })
}

/** JSON-safe change map for audit details (Decimals/dates -> strings, passwords masked). */
export function auditChanges(changes) {
  return Object.fromEntries(
    Object.entries(changes).map(([k, v]) => [k, k === 'password' ? '***' : v === null || typeof v === 'boolean' || typeof v === 'number' ? v : String(v)]),
  )
}
