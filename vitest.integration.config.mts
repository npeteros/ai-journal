import { config as loadDotenv } from 'dotenv'
import { configDefaults, defineConfig } from 'vitest/config'
import { getSafeTestDatabaseUrl } from './src/server/api/routers/v1/__tests__/integration/test-db-url'

// Loads `.env` without overriding variables already set (e.g. DATABASE_URL_TEST in CI).
loadDotenv({ quiet: true })

const INTEGRATION_DIR = 'src/server/api/routers/v1/__tests__/integration'
const databaseUrl = getSafeTestDatabaseUrl()

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/__tests__/integration/**/*.test.ts'],
    exclude: [...configDefaults.exclude],
    globalSetup: [`${INTEGRATION_DIR}/global-setup.ts`],
    setupFiles: [`${INTEGRATION_DIR}/setup.ts`],
    // Every file shares the one test database and truncates it between tests.
    fileParallelism: false,
    // `src/lib/prisma.ts` reads DATABASE_URL, so the routers' real client talks to the test database.
    env: {
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
    },
  },
})
