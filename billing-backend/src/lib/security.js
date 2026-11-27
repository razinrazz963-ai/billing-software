import crypto from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

export const hashPassword = (password) => bcrypt.hash(password, env.BCRYPT_ROUNDS)

export async function verifyPassword(password, hash) {
  try {
    return await bcrypt.compare(password, hash)
  } catch {
    return false
  }
}

export function createAccessToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role, bid: user.business_id, type: 'access' }, env.JWT_SECRET_KEY, {
    algorithm: env.JWT_ALGORITHM,
    expiresIn: env.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
  })
}

/** Returns { token, jti, expiresAt }. */
export function createRefreshToken(userId) {
  const jti = crypto.randomBytes(16).toString('hex')
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_EXPIRE_DAYS * 86400_000)
  const token = jwt.sign({ sub: String(userId), type: 'refresh', jti }, env.JWT_SECRET_KEY, {
    algorithm: env.JWT_ALGORITHM,
    expiresIn: env.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
  })
  return { token, jti, expiresAt }
}

/** Throws on invalid/expired/wrong-type tokens. */
export function decodeToken(token, expectedType) {
  const payload = jwt.verify(token, env.JWT_SECRET_KEY, { algorithms: [env.JWT_ALGORITHM] })
  if (payload.type !== expectedType) throw new Error('wrong token type')
  return payload
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')
