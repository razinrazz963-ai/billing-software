import { createApp } from './app.js'
import { env } from './config/env.js'
import { prisma } from './lib/prisma.js'

if (env.DATA_STORE === 'memory') {
  const { bootstrapMemoryStore, DEV_ACCOUNTS } = await import('./data/memory/bootstrap.js')
  const { password, hasAdmin } = await bootstrapMemoryStore()
  console.warn(`\n  WARNING: ${env.DEMO_MODE ? 'HOSTED DEMO' : 'DEVELOPMENT-ONLY'} in-memory storage. All data is lost when the server stops.`)
  console.warn('  Set DATA_STORE=postgres and DATABASE_URL to use PostgreSQL.\n')
  console.log('  Login accounts (password: %s)', env.DEMO_MODE ? 'from DEMO_PASSWORD env' : password)
  console.log('    super admin : %s', hasAdmin ? DEV_ACCOUNTS.superAdmin : 'disabled (set DEMO_ADMIN_PASSWORD to enable)')
  console.log('    owner       : %s', DEV_ACCOUNTS.owner)
  console.log('    cashier     : %s\n', DEV_ACCOUNTS.cashier)
}

const app = createApp()
const server = app.listen(env.PORT, () => {
  console.log(`${env.APP_NAME} listening on http://localhost:${env.PORT} (${env.APP_ENV}, storage: ${env.DATA_STORE})`)
})
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${env.PORT} is already in use. Stop the other server or set PORT in .env.`)
  else console.error(err)
  process.exit(1)
})

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`)
  server.close(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10000).unref()
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
