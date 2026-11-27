// Applies migrations to the dedicated test database before `node --test`.
// Requires TEST_DATABASE_URL (a disposable database — all tables are truncated by the tests).
import 'dotenv/config'
import { execSync } from 'node:child_process'

const url = process.env.TEST_DATABASE_URL
if (!url) {
  console.log('TEST_DATABASE_URL not set: tests run against the in-memory development store.')
  process.exit(0)
}
if (url === process.env.DATABASE_URL) {
  console.error('TEST_DATABASE_URL must differ from DATABASE_URL (tests wipe all data).')
  process.exit(1)
}
execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } })
