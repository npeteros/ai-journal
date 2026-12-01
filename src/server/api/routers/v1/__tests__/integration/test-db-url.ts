const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/**
 * Returns `DATABASE_URL_TEST` once it is safe to migrate and truncate: it must point at a local
 * database (the Docker container) and must not be the app's own `DATABASE_URL`. This keeps the
 * integration suite from ever touching the Supabase dev or production database.
 */
export function getSafeTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.DATABASE_URL_TEST
  if (!url) {
    throw new Error(
      'DATABASE_URL_TEST is not set. Copy it from .env.example and run `npm run test:db:up`.',
    )
  }

  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    throw new Error('DATABASE_URL_TEST is not a valid connection URL.')
  }

  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `DATABASE_URL_TEST must point at a local database (got host "${host}"). ` +
        'The integration tests truncate tables and must never run against a shared database.',
    )
  }

  if (url === env.DATABASE_URL || url === env.DIRECT_URL) {
    throw new Error('DATABASE_URL_TEST must be different from DATABASE_URL and DIRECT_URL.')
  }

  return url
}
