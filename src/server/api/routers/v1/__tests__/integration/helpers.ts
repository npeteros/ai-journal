import { TRPCError } from '@trpc/server'
import { expect } from 'vitest'
import { createCallerFactory, createTRPCRouter, type TRPCContext } from '@/src/server/trpc/init'
import { entryRouter } from '../../entry'
import { tagRouter } from '../../tag'

export const TEST_USERS = {
  A: 'integration-user-a',
  B: 'integration-user-b',
} as const

const testRouter = createTRPCRouter({ entry: entryRouter, tag: tagRouter })
const createCaller = createCallerFactory(testRouter)

/** A tRPC caller signed in as `userId`; the mocked auth in setup.ts reads the header. */
export function callerFor(userId: string) {
  const ctx = {
    headers: new Headers({ 'x-test-user-id': userId }),
    session: { id: `session-${userId}`, userId },
    user: { id: userId, name: userId, email: `${userId}@example.com`, deletedAt: null },
  } as unknown as TRPCContext
  return createCaller(ctx)
}

export async function expectTrpcError(promise: Promise<unknown>, code: TRPCError['code']) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(TRPCError)
  expect((error as TRPCError).code).toBe(code)
}

export const TIME_ZONE = 'UTC'
