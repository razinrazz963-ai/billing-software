// Data client selection. `prisma` is the Prisma Client (PostgreSQL) or, in development only,
// the in-memory store that implements the same API (src/data/memory/client.js).
import { Prisma, PrismaClient } from '@prisma/client'
import { env } from '../config/env.js'
import { createMemoryClient } from '../data/memory/client.js'

export const prisma = env.DATA_STORE === 'memory' ? createMemoryClient() : new PrismaClient()
export { Prisma }

export const isUniqueViolation = (e) => e?.code === 'P2002'
