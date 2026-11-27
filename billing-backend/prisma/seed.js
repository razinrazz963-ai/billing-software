/*
 * DEVELOPMENT-ONLY demo data. Refuses to run when APP_ENV=production.
 * Usage: npm run db:seed
 * Creates a super admin, an Indian cafe (INR, GST, tax-exclusive) and a UAE supermarket
 * (AED, VAT 5%, tax-inclusive) with branches, staff, products and stock. Safe to re-run.
 */
import { env } from '../src/config/env.js'
import { prisma } from '../src/lib/prisma.js'
import { hashPassword } from '../src/lib/security.js'
import { applyMovement } from '../src/services/inventory.service.js'
import { createBusiness } from '../src/services/tenant.service.js'

if (env.isProduction) {
  console.error('Refusing to seed demo data with APP_ENV=production')
  process.exit(1)
}

// Demo-only password, printed below; never used outside development.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo@12345'

const DEMOS = [
  {
    name: 'Demo Chai Cafe', type: 'cafe', domain: 'cafe.demo',
    settings: {
      currency: 'INR', timezone: 'Asia/Kolkata', tax_label: 'GST', prices_include_tax: false, default_tax_rate: '5',
      round_off_total: true, invoice_prefix: 'CAFE', tax_registration_no: '29ABCDE1234F1Z5', require_open_register: true,
      payment_methods: ['cash', 'card', 'upi'],
    },
    branch: { name: 'Koramangala', code: 'BLR1' },
    categories: {
      Beverages: [['Masala Chai', 'CH-001', '8901000000011', '30.00'], ['Filter Coffee', 'CF-001', '8901000000028', '45.00']],
      Snacks: [['Samosa', 'SN-001', null, '20.00'], ['Veg Puff', 'SN-002', null, '35.00']],
    },
  },
  {
    name: 'Demo Fresh Mart', type: 'supermarket', domain: 'mart.demo',
    settings: {
      currency: 'AED', timezone: 'Asia/Dubai', tax_label: 'VAT', prices_include_tax: true, default_tax_rate: '5',
      invoice_prefix: 'FM', tax_registration_no: '100000000000003', require_open_register: false, payment_methods: ['cash', 'card'],
    },
    branch: { name: 'Deira', code: 'DXB1' },
    categories: {
      Grocery: [['Basmati Rice 5kg', 'GR-001', '6291000000017', '42.50'], ['Tomatoes (kg)', 'GR-002', '6291000000024', '6.75']],
      Dairy: [['Fresh Milk 1L', 'DA-001', '6291000000031', '6.50']],
    },
  },
]

async function main() {
  const hash = await hashPassword(DEMO_PASSWORD)
  let admin = await prisma.user.findUnique({ where: { email: 'superadmin@billing.demo' } })
  if (!admin) {
    admin = await prisma.user.create({ data: { email: 'superadmin@billing.demo', full_name: 'Platform Admin', password_hash: hash, role: 'super_admin' } })
  }
  for (const demo of DEMOS) {
    if (await prisma.business.findFirst({ where: { name: demo.name } })) {
      console.log(`skip: ${demo.name} exists`)
      continue
    }
    const biz = await createBusiness(admin, {
      name: demo.name, business_type: demo.type, settings: demo.settings,
      owner: { email: `owner@${demo.domain}`, full_name: 'Demo Owner', password: DEMO_PASSWORD },
      first_branch: demo.branch,
    })
    const branch = await prisma.branch.findFirst({ where: { business_id: biz.id } })
    await prisma.$transaction(async (tx) => {
      await tx.user.createMany({
        data: [
          { business_id: biz.id, branch_id: branch.id, email: `manager@${demo.domain}`, full_name: 'Demo Manager', password_hash: hash, role: 'manager' },
          { business_id: biz.id, branch_id: branch.id, email: `cashier@${demo.domain}`, full_name: 'Demo Cashier', password_hash: hash, role: 'cashier' },
        ],
      })
      await tx.counter.create({ data: { business_id: biz.id, branch_id: branch.id, name: 'Counter 2' } })
      for (const [catName, products] of Object.entries(demo.categories)) {
        const cat = await tx.category.create({ data: { business_id: biz.id, name: catName } })
        for (const [name, sku, barcode, price] of products) {
          const fractional = name.includes('(kg)')
          const p = await tx.product.create({
            data: {
              business_id: biz.id, category_id: cat.id, name, sku, barcode, price, tax_rate: '5',
              unit: fractional ? 'kg' : 'pcs', allow_fractional_qty: fractional,
            },
          })
          await applyMovement(tx, {
            businessId: biz.id, branchId: branch.id, product: p, change: '100', movementType: 'opening',
            user: admin, allowNegative: false, referenceType: 'seed',
          })
        }
      }
    }, { timeout: 30000 })
    console.log(`created: ${demo.name} (owner@${demo.domain}, manager@${demo.domain}, cashier@${demo.domain})`)
  }
  console.log(`super admin: superadmin@billing.demo | demo password: ${DEMO_PASSWORD}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
