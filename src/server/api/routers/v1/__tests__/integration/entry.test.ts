import { beforeEach, describe, expect, it, vi } from 'vitest'
import prisma from '@/src/lib/prisma'
import { callerFor, expectTrpcError, TEST_USERS, TIME_ZONE } from './helpers'

// Lets a test make the tag write fail *after* it has written rows, inside the transaction.
const tagWrite = vi.hoisted(() => ({ fail: false }))

vi.mock('@/src/server/api/routers/v1/entry/core/mutations/shared', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/src/server/api/routers/v1/entry/core/mutations/shared')>()
  return {
    ...actual,
    findOrCreateTags: async (...args: Parameters<typeof actual.findOrCreateTags>) => {
      const tags = await actual.findOrCreateTags(...args)
      if (tagWrite.fail) throw new Error('Simulated tag write failure')
      return tags
    },
  }
})

const userA = callerFor(TEST_USERS.A)
const userB = callerFor(TEST_USERS.B)

function createEntry(
  caller: ReturnType<typeof callerFor>,
  overrides: { title?: string; body?: string; writtenAt?: string; tags?: string[] } = {},
) {
  return caller.entry.create({
    title: overrides.title ?? 'An entry',
    body: overrides.body ?? 'Some words',
    writtenAt: overrides.writtenAt ?? '2026-11-15T10:00:00.000Z',
    timeZone: TIME_ZONE,
    tags: overrides.tags ?? [],
  })
}

beforeEach(() => {
  tagWrite.fail = false
})

describe('entry.create', () => {
  it('creates the entry with its tags, de-duplicating names case-insensitively', async () => {
    const entry = await createEntry(userA, { tags: ['Work', 'work', 'Health'] })

    const found = await userA.entry.findOne({ id: entry.id })
    expect(found.tags.map((tag) => tag.name)).toEqual(['Health', 'Work'])
    expect(await prisma.tag.count({ where: { userId: TEST_USERS.A } })).toBe(2)
    expect(found.entryDate.toISOString()).toBe('2026-11-15T00:00:00.000Z')
  })

  it('reuses an existing tag whatever its case', async () => {
    await createEntry(userA, { tags: ['Work'] })
    await createEntry(userA, { tags: ['WORK'] })

    const tags = await prisma.tag.findMany({ where: { userId: TEST_USERS.A } })
    expect(tags).toHaveLength(1)
    expect(await prisma.entryTag.count({ where: { tagId: tags[0].id } })).toBe(2)
  })
})

describe('entry.update', () => {
  it('replaces the tags', async () => {
    const entry = await createEntry(userA, { tags: ['Work', 'Health'] })

    await userA.entry.update({ id: entry.id, tags: ['Health', 'Family'] })

    const found = await userA.entry.findOne({ id: entry.id })
    expect(found.tags.map((tag) => tag.name)).toEqual(['Family', 'Health'])
    expect(await prisma.entryTag.count({ where: { entryId: entry.id } })).toBe(2)
  })

  it('updates the body and title', async () => {
    const entry = await createEntry(userA)

    const updated = await userA.entry.update({ id: entry.id, title: 'New title', body: 'New body' })

    expect(updated).toMatchObject({ title: 'New title', body: 'New body' })
  })
})

describe('entry.delete', () => {
  it('soft deletes the entry and hides it from queries', async () => {
    const entry = await createEntry(userA)

    await userA.entry.delete({ id: entry.id })

    const row = await prisma.entry.findUnique({ where: { id: entry.id } })
    expect(row?.deletedAt).toBeInstanceOf(Date)
    await expectTrpcError(userA.entry.findOne({ id: entry.id }), 'NOT_FOUND')
    expect((await userA.entry.findMany({})).total).toBe(0)
    await expectTrpcError(userA.entry.update({ id: entry.id, body: 'Edit' }), 'NOT_FOUND')
    await expectTrpcError(userA.entry.delete({ id: entry.id }), 'NOT_FOUND')
  })
})

describe('entry.findMany', () => {
  it('filters by search text in the title or body, ignoring case', async () => {
    const inTitle = await createEntry(userA, { title: 'Morning run', body: 'Felt good' })
    const inBody = await createEntry(userA, { title: 'Evening', body: 'Went for a RUN' })
    await createEntry(userA, { title: 'Reading', body: 'A quiet night' })

    const { items, total } = await userA.entry.findMany({ searchText: 'run' })

    expect(total).toBe(2)
    expect(items.map((item) => item.id).sort()).toEqual([inTitle.id, inBody.id].sort())
  })

  it('filters by tag, ignoring entries whose tag was deleted', async () => {
    const tagged = await createEntry(userA, { tags: ['Work'] })
    await createEntry(userA, { tags: ['Health'] })
    const workTag = await prisma.tag.findFirstOrThrow({
      where: { userId: TEST_USERS.A, normalizedName: 'work' },
    })

    const { items } = await userA.entry.findMany({ tagId: workTag.id })
    expect(items.map((item) => item.id)).toEqual([tagged.id])

    await userA.tag.delete({ id: workTag.id })
    expect((await userA.entry.findMany({ tagId: workTag.id })).total).toBe(0)
  })

  it('filters by an inclusive entry date range', async () => {
    await createEntry(userA, { writtenAt: '2026-11-01T10:00:00.000Z' })
    const start = await createEntry(userA, { writtenAt: '2026-11-10T10:00:00.000Z' })
    const end = await createEntry(userA, { writtenAt: '2026-11-20T10:00:00.000Z' })
    await createEntry(userA, { writtenAt: '2026-11-21T10:00:00.000Z' })

    const { items } = await userA.entry.findMany({
      entryStartDate: '2026-11-10',
      entryEndDate: '2026-11-20',
    })

    expect(items.map((item) => item.id)).toEqual([end.id, start.id])
  })

  it('orders by writtenAt descending and paginates with skip/take', async () => {
    const ids: string[] = []
    for (const day of [1, 2, 3, 4, 5]) {
      const entry = await createEntry(userA, {
        writtenAt: `2026-11-0${day}T10:00:00.000Z`,
      })
      ids.push(entry.id)
    }
    const newestFirst = [...ids].reverse()

    const firstPage = await userA.entry.findMany({ take: 2 })
    const secondPage = await userA.entry.findMany({ skip: 2, take: 2 })
    const lastPage = await userA.entry.findMany({ skip: 4, take: 2 })

    expect(firstPage.total).toBe(5)
    expect(firstPage.items.map((item) => item.id)).toEqual(newestFirst.slice(0, 2))
    expect(secondPage.items.map((item) => item.id)).toEqual(newestFirst.slice(2, 4))
    expect(lastPage.items.map((item) => item.id)).toEqual(newestFirst.slice(4))
  })

  it('breaks writtenAt ties by id descending', async () => {
    const writtenAt = '2026-11-15T10:00:00.000Z'
    const first = await createEntry(userA, { writtenAt })
    const second = await createEntry(userA, { writtenAt })

    const { items } = await userA.entry.findMany({})

    expect(items.map((item) => item.id)).toEqual([first.id, second.id].sort().reverse())
  })
})

describe('entry isolation', () => {
  it("does not let user B read, update or delete user A's entry", async () => {
    const entry = await createEntry(userA, { title: 'Private', body: 'Secret', tags: ['Work'] })

    await expectTrpcError(userB.entry.findOne({ id: entry.id }), 'NOT_FOUND')
    await expectTrpcError(userB.entry.update({ id: entry.id, body: 'Hacked' }), 'NOT_FOUND')
    await expectTrpcError(userB.entry.delete({ id: entry.id }), 'NOT_FOUND')
    expect((await userB.entry.findMany({})).total).toBe(0)
    expect((await userB.entry.findMany({ searchText: 'Secret' })).total).toBe(0)

    const row = await prisma.entry.findUniqueOrThrow({ where: { id: entry.id } })
    expect(row).toMatchObject({ body: 'Secret', deletedAt: null })
  })

  it("does not let user B filter by user A's tag", async () => {
    await createEntry(userA, { tags: ['Work'] })
    await createEntry(userB, { tags: ['Other'] })
    const tagA = await prisma.tag.findFirstOrThrow({ where: { userId: TEST_USERS.A } })

    expect((await userB.entry.findMany({ tagId: tagA.id })).total).toBe(0)
  })

  it("keeps user B's tags separate from user A's tags of the same name", async () => {
    await createEntry(userA, { tags: ['Work'] })
    await createEntry(userB, { tags: ['work'] })

    const tags = await prisma.tag.findMany({ select: { userId: true } })
    expect(tags.map((tag) => tag.userId).sort()).toEqual([TEST_USERS.A, TEST_USERS.B].sort())
  })
})

describe('entry transactions', () => {
  it('leaves no entry or tags behind when the tag write fails on create', async () => {
    tagWrite.fail = true

    await expect(createEntry(userA, { tags: ['Work'] })).rejects.toThrow()

    expect(await prisma.entry.count()).toBe(0)
    expect(await prisma.tag.count()).toBe(0)
    expect(await prisma.entryTag.count()).toBe(0)
  })

  it('leaves the entry unchanged when the tag write fails on update', async () => {
    const entry = await createEntry(userA, { body: 'Original', tags: ['Work'] })
    tagWrite.fail = true

    await expect(
      userA.entry.update({ id: entry.id, body: 'Changed', tags: ['Health'] }),
    ).rejects.toThrow()

    tagWrite.fail = false
    const found = await userA.entry.findOne({ id: entry.id })
    expect(found.body).toBe('Original')
    expect(found.tags.map((tag) => tag.name)).toEqual(['Work'])
    expect(await prisma.tag.count({ where: { normalizedName: 'health' } })).toBe(0)
  })
})
