/*
 * DEVELOPMENT-ONLY: creates login accounts in the in-memory store on startup.
 * No catalog, customer or sales data is created — add your own through the app.
 * Override the password with DEMO_PASSWORD in .env.
 */
import { prisma } from '../../lib/prisma.js'
import { hashPassword } from '../../lib/security.js'
import { createBusiness } from '../../services/tenant.service.js'

export const DEV_ACCOUNTS = {
  superAdmin: 'superadmin@demo.local',
  owner: 'owner@demo.local',
  cashier: 'cashier@demo.local',
}

export async function bootstrapMemoryStore() {
  const password = process.env.DEMO_PASSWORD || 'Demo@12345'
  const hash = await hashPassword(password)
  const admin = await prisma.user.create({
    data: { email: DEV_ACCOUNTS.superAdmin, full_name: 'Platform Admin', password_hash: hash, role: 'super_admin' },
  })
  const business = await createBusiness(admin, {
    name: process.env.DEMO_BUSINESS_NAME || 'My Business',
    business_type: process.env.DEMO_BUSINESS_TYPE || 'retail',
    settings: { currency: 'INR', timezone: 'Asia/Kolkata', tax_label: 'GST' },
    owner: { email: DEV_ACCOUNTS.owner, full_name: 'Business Owner', password },
    first_branch: { name: 'Main Branch', code: 'MAIN' },
  })
  const branch = await prisma.branch.findFirst({ where: { business_id: business.id } })
  await prisma.user.create({
    data: { business_id: business.id, branch_id: branch.id, email: DEV_ACCOUNTS.cashier, full_name: 'Cashier', password_hash: hash, role: 'cashier' },
  })
  return { password }
}
