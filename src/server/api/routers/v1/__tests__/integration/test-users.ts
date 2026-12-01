// Kept apart from helpers.ts: setup.ts imports this, and anything setup.ts imports is loaded
// before a test file's `vi.mock` calls, so it must not pull in the routers.
export const TEST_USERS = {
  A: 'integration-user-a',
  B: 'integration-user-b',
} as const
