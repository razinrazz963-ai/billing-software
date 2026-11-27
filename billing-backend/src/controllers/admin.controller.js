// Platform super-admin: manage client businesses.
import { BUSINESS_TYPES, IMPLEMENTED_MODULES, PRESETS } from '../core/features.js'
import { badRequest, notFound } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { hashPassword } from '../lib/security.js'
import { branchOut, businessDetailOut, businessOut, page, settingsOut, userOut } from '../lib/serialize.js'
import { auditChanges, record } from '../services/audit.service.js'
import { createBranch, createBusiness, ensureEmailFree, loadBusinessDetail, settingsData } from '../services/tenant.service.js'

async function business(id) {
  const b = await loadBusinessDetail(id)
  if (!b) throw notFound('Business')
  return b
}

export function presets(_req, res) {
  res.json({ business_types: BUSINESS_TYPES, presets: PRESETS, implemented_modules: [...IMPLEMENTED_MODULES].sort() })
}

export async function listBusinesses(req, res) {
  const { q, is_active, limit, offset } = req.valid.query
  const where = {}
  if (q) where.name = { contains: q, mode: 'insensitive' }
  if (is_active !== undefined) where.is_active = is_active
  const [total, items] = await Promise.all([
    prisma.business.count({ where }),
    prisma.business.findMany({ where, orderBy: { id: 'asc' }, take: limit, skip: offset }),
  ])
  res.json(page(items.map(businessOut), total, limit, offset))
}

export async function create(req, res) {
  const b = await createBusiness(req.ctx.user, req.valid.body)
  res.status(201).json(businessDetailOut(await business(b.id)))
}

export async function getBusiness(req, res) {
  res.json(businessDetailOut(await business(req.params.id)))
}

export async function updateBusiness(req, res) {
  const b = await business(req.params.id)
  const changes = settingsData(req.valid.body)
  await prisma.$transaction(async (tx) => {
    await tx.business.update({ where: { id: b.id }, data: changes })
    if (changes.is_active === false) {
      // sign out all users of the deactivated business
      await tx.refreshToken.updateMany({ where: { revoked: false, user: { business_id: b.id } }, data: { revoked: true } })
    }
    await record(tx, req.ctx.user, 'business.updated', 'business', b.id, auditChanges(changes), { businessId: b.id })
  })
  res.json(businessOut(await prisma.business.findUnique({ where: { id: b.id } })))
}

export async function setModules(req, res) {
  const b = await business(req.params.id)
  const modules = [...new Set(req.valid.body.enabled_modules)].sort()
  const updated = await prisma.business.update({ where: { id: b.id }, data: { enabled_modules: modules } })
  await record(null, req.ctx.user, 'business.modules_updated', 'business', b.id, { enabled_modules: modules }, { businessId: b.id })
  res.json(businessOut(updated))
}

export async function updateSettings(req, res) {
  const b = await business(req.params.id)
  const changes = settingsData(req.valid.body)
  const s = await prisma.businessSettings.update({ where: { business_id: b.id }, data: changes })
  await record(null, req.ctx.user, 'settings.updated', 'business_settings', s.id, auditChanges(changes), { businessId: b.id })
  res.json(settingsOut(s))
}

export async function addBranch(req, res) {
  const b = await business(req.params.id)
  const branch = await prisma.$transaction(async (tx) => {
    const br = await createBranch(tx, b.id, req.valid.body)
    await record(tx, req.ctx.user, 'branch.created', 'branch', br.id, { code: br.code }, { businessId: b.id })
    return br
  })
  res.status(201).json(branchOut(branch))
}

export async function businessUsers(req, res) {
  await business(req.params.id)
  const users = await prisma.user.findMany({ where: { business_id: req.params.id }, orderBy: { id: 'asc' } })
  res.json(users.map(userOut))
}

export async function addOwner(req, res) {
  await business(req.params.id)
  const { email, full_name, password } = req.valid.body
  const u = await prisma.user.create({
    data: {
      business_id: req.params.id, email: await ensureEmailFree(prisma, email), full_name,
      password_hash: await hashPassword(password), role: 'owner',
    },
  })
  await record(null, req.ctx.user, 'user.created', 'user', u.id, { role: 'owner' }, { businessId: req.params.id })
  res.status(201).json(userOut(u))
}

export async function updateOwner(req, res) {
  const u = await prisma.user.findUnique({ where: { id: req.params.id } })
  if (!u || u.role === 'super_admin') throw notFound('User')
  const changes = req.valid.body
  if ('branch_id' in changes) throw badRequest('not_supported', 'Use the business staff endpoints to change branch assignment')
  const data = {}
  if (changes.full_name) data.full_name = changes.full_name
  if (changes.is_active !== undefined && changes.is_active !== null) data.is_active = changes.is_active
  if (changes.password) data.password_hash = await hashPassword(changes.password)
  const updated = await prisma.$transaction(async (tx) => {
    const r = await tx.user.update({ where: { id: u.id }, data })
    if (changes.password || changes.is_active === false) {
      await tx.refreshToken.updateMany({ where: { user_id: u.id, revoked: false }, data: { revoked: true } })
    }
    await record(tx, req.ctx.user, 'user.updated', 'user', u.id, auditChanges(changes), { businessId: u.business_id })
    return r
  })
  res.json(userOut(updated))
}
