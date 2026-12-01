import { execSync } from 'node:child_process'
import { config as loadDotenv } from 'dotenv'
import { Client } from 'pg'
import { getSafeTestDatabaseUrl } from './test-db-url'

/** Runs once per `npm run test:integration`: checks the Docker database and applies migrations. */
export default async function setup() {
  loadDotenv({ quiet: true })
  const databaseUrl = getSafeTestDatabaseUrl()

  const client = new Client({ connectionString: databaseUrl })
  try {
    await client.connect()
  } catch (error) {
    throw new Error(
      'Could not connect to the integration test database. Run `npm run test:db:up` first.',
      { cause: error },
    )
  } finally {
    await client.end().catch(() => undefined)
  }

  // Only the disposable test database is migrated: DATABASE_URL is overridden for this process.
  execSync('npx prisma migrate deploy --config prisma7.config.ts', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl },
  })
}
