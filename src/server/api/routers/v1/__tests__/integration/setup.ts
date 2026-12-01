import { afterAll, beforeEach, vi } from 'vitest'
import prisma from '@/src/lib/prisma'
import { TEST_USERS } from './test-users'

// Mutations look the session up again (see `isAuthed` in src/server/trpc/init.ts). The fake
// session is keyed by a header, so callers for different users can be used side by side.
vi.mock('@/src/server/auth/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async ({ headers }: { headers: Headers }) => {
        const userId = headers.get('x-test-user-id')
        if (!userId) return null
        return {
          session: { id: `session-${userId}`, userId },
          user: { id: userId, name: userId, email: `${userId}@example.com`, deletedAt: null },
        }
      }),
    },
  },
}))

// These call AI models; the integration tests cover the database, not the model calls.
vi.mock('@/src/server/api/routers/v1/entry/services/EntryTitleService', () => ({
  entryTitleService: { generate: vi.fn(async () => 'Generated title') },
}))
vi.mock('@/src/server/api/routers/v1/entry/services/scheduleEntryAnalysis', () => ({
  scheduleEntryAnalysis: vi.fn(),
}))

beforeEach(async () => {
  // Raw SQL reset of the disposable test database (DATABASE_URL_TEST, checked to be local).
  // CASCADE clears every table that references the users, including entries, tags and links.
  await prisma.$executeRaw`TRUNCATE TABLE "user", "entry", "tag", "entry_tag" RESTART IDENTITY CASCADE`
  await prisma.user.createMany({
    data: Object.values(TEST_USERS).map((id) => ({ id, name: id, email: `${id}@example.com` })),
  })
})

afterAll(async () => {
  await prisma.$disconnect()
})
