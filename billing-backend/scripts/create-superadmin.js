/*
 * Create (or reset the password of) the platform super admin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD
 * in .env or the environment.  Usage: npm run create-superadmin
 */
import { env } from '../src/config/env.js'
import { prisma } from '../src/lib/prisma.js'
import { hashPassword } from '../src/lib/security.js'

const email = env.SUPERADMIN_EMAIL.trim().toLowerCase()
const password = env.SUPERADMIN_PASSWORD

try {
  if (!email || password.length < 12) throw new Error('Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD (min 12 chars) in .env')
  const user = await prisma.user.findUnique({ where: { email } })
  const password_hash = await hashPassword(password)
  if (!user) {
    await prisma.user.create({ data: { email, full_name: 'Platform Admin', password_hash, role: 'super_admin' } })
    console.log(`Created super admin ${email}`)
  } else if (user.role !== 'super_admin') {
    throw new Error(`${email} already exists as a non-admin user`)
  } else {
    await prisma.user.update({ where: { id: user.id }, data: { password_hash, is_active: true } })
    console.log(`Reset password for super admin ${email}`)
  }
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
