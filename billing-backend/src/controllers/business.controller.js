// Tenant-side configuration: settings, branches, counters, staff.
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { hashPassword } from '../lib/security.js'
import { branchOut, counterOut, settingsOut, userOut } from '../lib/serialize.js'
import { auditChanges, record } from '../services/audit.service.js'
import { createBranch, ensureEmailFree, settingsData } from '../services/tenant.service.js'

// ---------- settings ----------
export function getSettings(req, res) {
  res.json(settingsOut(req.ctx.settings))
}

export async function updateSettings(req, res) {
  const changes = settingsData(req.valid.body)
  const s = await prisma.businessSettings.update({ where: { business_id: req.ctx.businessId }, data: changes })
  await record(null, req.ctx.user, 'settings.updated', 'business_settings', s.id, auditChanges(changes))
  res.json(settingsOut(s))
}

// ---------- branches ----------
export async function listBranches(req, res) {
  const rows = await prisma.branch.findMany({
    where: { business_id: req.ctx.businessId, ...req.ctx.branchWhere('id') },
    orderBy: { id: 'asc' },
  })
  res.json(rows.map(branchOut))
}

export async function addBranch(req, res) {
  const b = await prisma.$transaction(async (tx) => {
    const br = await createBranch(tx, req.ctx.businessId, req.valid.body)
    await record(tx, req.ctx.user, 'branch.created', 'branch', br.id, { code: br.code }, { branchId: br.id })
    return br
  })
  res.status(201).json(branchOut(b))
}

export async function updateBranch(req, res) {
  const b = await req.ctx.getBranch(req.params.id)
  const changes = settingsData(req.valid.body)
  const updated = await prisma.branch.update({ where: { id: b.id }, data: changes })
  await record(null, req.ctx.user, 'branch.updated', 'branch', b.id, changes, { branchId: b.id })
  res.json(branchOut(updated))
}

// ---------- counters ----------
export async function listCounters(req, res) {
  const b = await req.ctx.getBranch(req.params.id)
  const rows = await prisma.counter.findMany({ where: { branch_id: b.id }, orderBy: { id: 'asc' } })
  res.json(rows.map(counterOut))
}

export async function addCounter(req, res) {
  const b = await req.ctx.getBranch(req.params.id)
  const { name } = req.valid.body
  if (await prisma.counter.findFirst({ where: { branch_id: b.id, name } })) {
    throw conflict('counter_name_taken', 'Counter name already exists in this branch')
  }
  const c = await prisma.counter.create({ data: { business_id: req.ctx.businessId, branch_id: b.id, name } })
  await record(null, req.ctx.user, 'counter.created', 'counter', c.id, { name: c.name }, { branchId: b.id })
  res.status(201).json(counterOut(c))
}

export async function updateCounter(req, res) {
  const c = await prisma.counter.findFirst({ where: { id: req.params.id, business_id: req.ctx.businessId } })
  if (!c) throw notFound('Counter')
  await req.ctx.getBranch(c.branch_id)
  const changes = settingsData(req.valid.body)
  if (changes.name && changes.name !== c.name && (await prisma.counter.findFirst({ where: { branch_id: c.branch_id, name: changes.name } }))) {
    throw conflict('counter_name_taken', 'Counter name already exists in this branch')
  }
  const updated = await prisma.counter.update({ where: { id: c.id }, data: changes })
  await record(null, req.ctx.user, 'counter.updated', 'counter', c.id, changes, { branchId: c.branch_id })
  res.json(counterOut(updated))
}

// ---------- staff ----------
function canManage(ctx, role, branchId) {
  if (ctx.role === 'owner') {
    if (!['manager', 'cashier'].includes(role)) {
      throw forbidden('Owners can manage managers and cashiers only (owners are managed by the platform admin)')
    }
  } else if (ctx.role === 'manager') {
    if (role !== 'cashier' || branchId !== ctx.user.branch_id) throw forbidden('Managers can only manage cashiers in their own branch')
  } else throw forbidden()
}

export async function listStaff(req, res) {
  const where = { business_id: req.ctx.businessId }
  if (req.ctx.role === 'manager') where.branch_id = req.ctx.user.branch_id
  const users = await prisma.user.findMany({ where, orderBy: { id: 'asc' } })
  res.json(users.map(userOut))
}

export async function createStaff(req, res) {
  const d = req.valid.body
  canManage(req.ctx, d.role, d.branch_id ?? null)
  if (d.branch_id === undefined || d.branch_id === null) throw badRequest('branch_required', 'Managers and cashiers must be assigned to a branch')
  await req.ctx.getBranch(d.branch_id)
  const u = await prisma.user.create({
    data: {
      business_id: req.ctx.businessId, branch_id: d.branch_id, email: await ensureEmailFree(prisma, d.email),
      full_name: d.full_name, password_hash: await hashPassword(d.password), role: d.role,
    },
  })
  await record(null, req.ctx.user, 'user.created', 'user', u.id, { role: u.role }, { branchId: u.branch_id })
  res.status(201).json(userOut(u))
}

export async function updateStaff(req, res) {
  const u = await prisma.user.findFirst({ where: { id: req.params.id, business_id: req.ctx.businessId } })
  if (!u) throw notFound('User')
  canManage(req.ctx, u.role, u.branch_id)
  const changes = req.valid.body
  const data = {}
  if (changes.branch_id !== undefined && changes.branch_id !== null) {
    canManage(req.ctx, u.role, changes.branch_id)
    await req.ctx.getBranch(changes.branch_id)
    data.branch_id = changes.branch_id
  }
  if (changes.full_name) data.full_name = changes.full_name
  if (changes.is_active !== undefined && changes.is_active !== null) data.is_active = changes.is_active
  if (changes.password) data.password_hash = await hashPassword(changes.password)
  const updated = await prisma.$transaction(async (tx) => {
    const r = await tx.user.update({ where: { id: u.id }, data })
    if (changes.password || changes.is_active === false) {
      await tx.refreshToken.updateMany({ where: { user_id: u.id, revoked: false }, data: { revoked: true } })
    }
    await record(tx, req.ctx.user, 'user.updated', 'user', u.id, auditChanges(changes), { branchId: r.branch_id })
    return r
  })
  res.json(userOut(updated))
}
