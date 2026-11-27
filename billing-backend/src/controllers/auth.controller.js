import { env } from '../config/env.js'
import { badRequest, forbidden, unauthorized } from '../lib/errors.js'
import { lockRow } from '../data/locks.js'
import { prisma } from '../lib/prisma.js'
import { createAccessToken, createRefreshToken, decodeToken, hashPassword, verifyPassword } from '../lib/security.js'
import { userOut } from '../lib/serialize.js'
import { record } from '../services/audit.service.js'

// dummy hash so unknown emails take similar time as wrong passwords
const dummyHash = hashPassword('dummy-password-for-timing')

async function issue(user) {
  const access = createAccessToken(user)
  const { token, jti, expiresAt } = createRefreshToken(user.id)
  await prisma.refreshToken.create({ data: { user_id: user.id, jti, expires_at: expiresAt } })
  return { access_token: access, refresh_token: token, token_type: 'bearer', expires_in: env.ACCESS_TOKEN_EXPIRE_MINUTES * 60 }
}

async function checkLoginAllowed(user) {
  if (!user.is_active) throw unauthorized('Invalid credentials')
  if (user.role !== 'super_admin') {
    const b = user.business_id ? await prisma.business.findUnique({ where: { id: user.business_id } }) : null
    if (!b || !b.is_active) throw forbidden('Business is deactivated', 'business_inactive')
  }
}

const revokeAll = (userId) => prisma.refreshToken.updateMany({ where: { user_id: userId, revoked: false }, data: { revoked: true } })

export async function login(req, res) {
  const { email, password } = req.valid.body
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } })
  if (!user) {
    await verifyPassword(password, await dummyHash)
    throw unauthorized('Invalid credentials')
  }
  if (!(await verifyPassword(password, user.password_hash))) throw unauthorized('Invalid credentials')
  await checkLoginAllowed(user)
  await prisma.user.update({ where: { id: user.id }, data: { last_login_at: new Date() } })
  await record(null, user, 'auth.login', 'user', user.id)
  res.json(await issue(user))
}

/** Rotates the refresh token: the presented token is revoked and a new pair is issued. */
export async function refresh(req, res) {
  let payload
  try {
    payload = decodeToken(req.valid.body.refresh_token, 'refresh')
  } catch {
    throw unauthorized('Invalid or expired refresh token')
  }
  const result = await prisma.$transaction(async (tx) => {
    const jti = String(payload.jti)
    const rt = (await lockRow(tx, 'refreshToken', { jti })) ? await tx.refreshToken.findUnique({ where: { jti } }) : null
    if (!rt || String(rt.user_id) !== payload.sub) return { error: 'Invalid refresh token' }
    if (rt.revoked) return { reuse: rt.user_id }
    if (rt.expires_at < new Date()) return { error: 'Refresh token expired' }
    await tx.refreshToken.update({ where: { id: rt.id }, data: { revoked: true } })
    return { userId: rt.user_id }
  })
  if (result.reuse) {
    // reuse of a rotated token: revoke every session of this user
    await revokeAll(result.reuse)
    throw unauthorized('Refresh token already used')
  }
  if (result.error) throw unauthorized(result.error)
  const user = await prisma.user.findUnique({ where: { id: result.userId } })
  if (!user) throw unauthorized('Invalid refresh token')
  await checkLoginAllowed(user)
  res.json(await issue(user))
}

export async function logout(req, res) {
  try {
    const payload = decodeToken(req.valid.body.refresh_token, 'refresh')
    await prisma.refreshToken.updateMany({ where: { jti: String(payload.jti) }, data: { revoked: true } })
  } catch {
    /* already invalid */
  }
  res.json({ message: 'Logged out' })
}

export function me(req, res) {
  const { user, business } = req.ctx
  const out = userOut(user)
  delete out.is_active
  delete out.last_login_at
  res.json({
    ...out,
    enabled_modules: business ? business.enabled_modules || [] : [],
    business_type: business ? business.business_type : null,
  })
}

export async function changePassword(req, res) {
  const { current_password, new_password } = req.valid.body
  const { user } = req.ctx
  if (!(await verifyPassword(current_password, user.password_hash))) throw badRequest('invalid_password', 'Current password is incorrect')
  const hash = await hashPassword(new_password)
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { password_hash: hash } }),
    prisma.refreshToken.updateMany({ where: { user_id: user.id, revoked: false }, data: { revoked: true } }),
    record(prisma, user, 'auth.password_changed', 'user', user.id),
  ])
  res.json({ message: 'Password changed; other sessions have been signed out' })
}
