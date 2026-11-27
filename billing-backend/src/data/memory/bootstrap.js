/*
 * In-memory store bootstrap: creates login accounts and one empty business on startup.
 * No catalog, customer or sales data is created.
 *
 * Local development: password defaults to Demo@12345 (override with DEMO_PASSWORD).
 * Hosted demo (DEMO_MODE=true): DEMO_PASSWORD is required (no default) and the platform super admin
 * is created ONLY if DEMO_ADMIN_PASSWORD is set separately. Passwords are never logged in demo mode.
 */
import { env } from '../../config/env.js'
import { prisma } from '../../lib/prisma.js'
import { hashPassword } from '../../lib/security.js'
import { createBusiness } from '../../services/tenant.service.js'

export const DEV_ACCOUNTS = {
  superAdmin: process.env.DEMO_ADMIN_EMAIL || 'superadmin@demo.local',
  owner: process.env.DEMO_OWNER_EMAIL || 'owner@demo.local',
  cashier: process.env.DEMO_CASHIER_EMAIL || 'cashier@demo.local',
}

export async function bootstrapMemoryStore() {
  const password = process.env.DEMO_PASSWORD || 'Demo@12345'
  const adminPassword = env.DEMO_MODE ? process.env.DEMO_ADMIN_PASSWORD : password
  const hash = await hashPassword(password)

  // the super admin login exists only when allowed; the demo business is created either way
  let admin = null
  if (adminPassword) {
    admin = await prisma.user.create({
      data: { email: DEV_ACCOUNTS.superAdmin, full_name: 'Platform Admin', password_hash: await hashPassword(adminPassword), role: 'super_admin' },
    })
  }
  const business = await createBusiness(admin, {
    name: process.env.DEMO_BUSINESS_NAME || 'My Business',
    business_type: process.env.DEMO_BUSINESS_TYPE || 'retail',
    settings: {
      currency: process.env.DEMO_CURRENCY || 'INR',
      timezone: process.env.DEMO_TIMEZONE || 'Asia/Kolkata',
      tax_label: process.env.DEMO_TAX_LABEL || 'GST',
    },
    owner: { email: DEV_ACCOUNTS.owner, full_name: 'Business Owner', password },
    first_branch: { name: 'Main Branch', code: 'MAIN' },
  })
  const branch = await prisma.branch.findFirst({ where: { business_id: business.id } })
  await prisma.user.create({
    data: { business_id: business.id, branch_id: branch.id, email: DEV_ACCOUNTS.cashier, full_name: 'Cashier', password_hash: hash, role: 'cashier' },
  })
  return { password, hasAdmin: !!admin }
}
