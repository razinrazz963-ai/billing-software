import 'dotenv/config'
import crypto from 'node:crypto'

const APP_ENV = process.env.APP_ENV || process.env.NODE_ENV || 'development'
const isProduction = APP_ENV.toLowerCase() === 'production'

// DATA_STORE: "postgres" (Prisma) or "memory" (DEVELOPMENT ONLY, data lost on restart).
// Default: postgres when DATABASE_URL is set, otherwise memory.
const DATA_STORE = (process.env.DATA_STORE || (process.env.DATABASE_URL ? 'postgres' : 'memory')).toLowerCase()
if (!['postgres', 'memory'].includes(DATA_STORE)) throw new Error('DATA_STORE must be "postgres" or "memory"')
if (DATA_STORE === 'memory' && isProduction) {
  throw new Error('In-memory storage is development-only. Set DATA_STORE=postgres and DATABASE_URL in production.')
}
if (DATA_STORE === 'postgres' && !process.env.DATABASE_URL) throw new Error('DATABASE_URL is required when DATA_STORE=postgres')

let secret = process.env.JWT_SECRET_KEY
if (!secret) {
  if (isProduction || DATA_STORE === 'postgres') throw new Error('Missing required environment variable JWT_SECRET_KEY')
  // memory mode: tokens only need to live as long as the in-memory data
  secret = crypto.randomBytes(48).toString('base64url')
}
if (secret.length < 32) throw new Error('JWT_SECRET_KEY must be at least 32 characters')

const cors = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)

export const env = Object.freeze({
  APP_ENV,
  APP_NAME: process.env.APP_NAME || 'Universal Billing API',
  PORT: Number(process.env.PORT || 5000),
  DATA_STORE,
  JWT_SECRET_KEY: secret,
  JWT_ALGORITHM: process.env.JWT_ALGORITHM || 'HS256',
  ACCESS_TOKEN_EXPIRE_MINUTES: Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 30),
  REFRESH_TOKEN_EXPIRE_DAYS: Number(process.env.REFRESH_TOKEN_EXPIRE_DAYS || 7),
  BCRYPT_ROUNDS: Number(process.env.BCRYPT_ROUNDS || 12),
  // development default allows the Vite dev server
  CORS_ORIGINS: cors.length || isProduction ? cors : ['http://localhost:5173', 'http://127.0.0.1:5173'],
  SUPERADMIN_EMAIL: process.env.SUPERADMIN_EMAIL || '',
  SUPERADMIN_PASSWORD: process.env.SUPERADMIN_PASSWORD || '',
  isProduction,
})
