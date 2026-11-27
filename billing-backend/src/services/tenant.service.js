import { PRESETS } from '../core/features.js'
import { conflict } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { hashPassword } from '../lib/security.js'
import { record } from './audit.service.js'

export async function ensureEmailFree(db, email) {
  const e = email.trim().toLowerCase()
  if (await db.user.findUnique({ where: { email: e }, select: { id: true } })) {
    throw conflict('email_taken', 'A user with this email already exists')
  }
  return e
}

/** Creates a branch with its invoice sequence and a default counter. Use inside a transaction. */
export async function createBranch(tx, businessId, data) {
  const code = data.code.toUpperCase()
  if (await tx.branch.findFirst({ where: { business_id: businessId, code }, select: { id: true } })) {
    throw conflict('branch_code_taken', 'Branch code already exists')
  }
  const branch = await tx.branch.create({
    data: { business_id: businessId, name: data.name, code, address: data.address ?? null, phone: data.phone ?? null },
  })
  await tx.invoiceSequence.create({ data: { branch_id: branch.id, next_number: 1 } })
  await tx.counter.create({ data: { business_id: businessId, branch_id: branch.id, name: 'Counter 1' } })
  return branch
}

/** Settings payload from validated input (drops null/undefined so DB defaults apply). */
export const settingsData = (s) => Object.fromEntries(Object.entries(s || {}).filter(([, v]) => v !== null && v !== undefined))

export async function createBusiness(actor, data) {
  const passwordHash = await hashPassword(data.owner.password)
  return prisma.$transaction(async (tx) => {
    const email = await ensureEmailFree(tx, data.owner.email)
    const modules = data.enabled_modules ?? PRESETS[data.business_type]
    const business = await tx.business.create({
      data: { name: data.name, business_type: data.business_type, enabled_modules: [...modules] },
    })
    await tx.businessSettings.create({ data: { business_id: business.id, ...settingsData(data.settings) } })
    await createBranch(tx, business.id, data.first_branch)
    const owner = await tx.user.create({
      data: { business_id: business.id, email, full_name: data.owner.full_name, password_hash: passwordHash, role: 'owner' },
    })
    await record(tx, actor, 'business.created', 'business', business.id,
      { name: business.name, type: business.business_type, owner_id: owner.id }, { businessId: business.id })
    return business
  })
}

export const loadBusinessDetail = (id) =>
  prisma.business.findUnique({ where: { id }, include: { settings: true, branches: { orderBy: { id: 'asc' } } } })
