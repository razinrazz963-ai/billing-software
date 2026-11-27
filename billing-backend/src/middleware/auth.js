/*
 * Authentication + tenant context. Every tenant query MUST filter by ctx.businessId.
 * Branch-scoped roles (manager, cashier) must go through ctx.getBranch() / ctx.branchWhere().
 */
import { BUSINESS_ROLES, MANAGEMENT_ROLES, ROLES } from '../core/features.js'
import { badRequest, forbidden, notFound, unauthorized } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { decodeToken } from '../lib/security.js'

export class Ctx {
  constructor(user, business) {
    this.user = user
    this.business = business
  }
  get role() {
    return this.user.role
  }
  get businessId() {
    return this.business.id
  }
  get settings() {
    return this.business.settings
  }
  get modules() {
    return Array.isArray(this.business?.enabled_modules) ? this.business.enabled_modules : []
  }
  get isBranchScoped() {
    return this.role === ROLES.MANAGER || this.role === ROLES.CASHIER
  }
  hasModule(m) {
    return this.modules.includes(m)
  }
  requireModule(m) {
    if (!this.hasModule(m)) throw forbidden(`Module '${m}' is not enabled for this business`, 'module_disabled')
  }

  /** Resolve a branch the user may act on. Branch-scoped users default to their own branch. */
  async getBranch(branchId, db = prisma) {
    if (branchId === undefined || branchId === null) {
      if (this.isBranchScoped) branchId = this.user.branch_id
      else {
        const ids = await db.branch.findMany({ where: { business_id: this.businessId }, select: { id: true }, take: 2 })
        if (ids.length !== 1) throw badRequest('branch_required', 'branch_id is required for businesses with multiple branches')
        branchId = ids[0].id
      }
    }
    if (this.isBranchScoped && branchId !== this.user.branch_id) throw forbidden('No access to this branch')
    const branch = await db.branch.findFirst({ where: { id: branchId, business_id: this.businessId } })
    if (!branch) throw notFound('Branch')
    return branch
  }

  /** Prisma where-fragment restricting `field` to branches visible to the user. */
  branchWhere(field = 'branch_id', branchId) {
    if (this.isBranchScoped) {
      if (branchId !== undefined && branchId !== null && branchId !== this.user.branch_id) throw forbidden('No access to this branch')
      return { [field]: this.user.branch_id }
    }
    return branchId !== undefined && branchId !== null ? { [field]: branchId } : {}
  }
}

export async function authenticate(req, _res, next) {
  const h = req.headers.authorization || ''
  const [scheme, token] = h.split(' ')
  if (!token || scheme.toLowerCase() !== 'bearer') throw unauthorized()
  let payload
  try {
    payload = decodeToken(token, 'access')
  } catch {
    throw unauthorized('Invalid or expired token')
  }
  const userId = Number(payload.sub)
  const user = Number.isInteger(userId) ? await prisma.user.findUnique({ where: { id: userId } }) : null
  if (!user || !user.is_active) throw unauthorized('User inactive or not found')
  let business = null
  if (user.role !== ROLES.SUPER_ADMIN) {
    business = user.business_id ? await prisma.business.findUnique({ where: { id: user.business_id }, include: { settings: true } }) : null
    if (!business) throw unauthorized('User has no business')
    if (!business.is_active) throw forbidden('Business is deactivated', 'business_inactive')
    if (user.role === ROLES.MANAGER || user.role === ROLES.CASHIER) {
      const branch = user.branch_id ? await prisma.branch.findUnique({ where: { id: user.branch_id } }) : null
      if (!branch || !branch.is_active || branch.business_id !== business.id) {
        throw forbidden('Assigned branch is inactive or missing', 'branch_inactive')
      }
    }
  }
  req.ctx = new Ctx(user, business)
  next()
}

export const requireRoles = (...roles) => [
  authenticate,
  (req, _res, next) => {
    if (!roles.includes(req.ctx.role)) throw forbidden('Insufficient role')
    next()
  },
]

export const requireModule = (module, ...roles) => [
  ...requireRoles(...(roles.length ? roles : BUSINESS_ROLES)),
  (req, _res, next) => {
    req.ctx.requireModule(module)
    next()
  },
]

/** Owners/managers always; cashiers only when the business enables settings.cashier_can_manage_catalog. */
export const catalogEditor = [
  ...requireRoles(...BUSINESS_ROLES),
  (req, _res, next) => {
    if (req.ctx.role === ROLES.CASHIER && !req.ctx.settings.cashier_can_manage_catalog) {
      throw forbidden('Cashiers are not allowed to manage products, categories or stock in this business', 'catalog_edit_disabled')
    }
    next()
  },
]

export const anyUser = [authenticate]
export const superAdmin = requireRoles(ROLES.SUPER_ADMIN)
export const anyBusinessUser = requireRoles(...BUSINESS_ROLES)
export const management = requireRoles(...MANAGEMENT_ROLES)
export const ownerOnly = requireRoles(ROLES.OWNER)
