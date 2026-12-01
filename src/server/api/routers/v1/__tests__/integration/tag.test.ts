import { describe, expect, it } from 'vitest'
import prisma from '@/src/lib/prisma'
import { callerFor, expectTrpcError, TEST_USERS, TIME_ZONE } from './helpers'

const userA = callerFor(TEST_USERS.A)
const userB = callerFor(TEST_USERS.B)

async function createEntryWithTags(caller: ReturnType<typeof callerFor>, tags: string[]) {
  return caller.entry.create({ title: 'Entry', body: 'Body', timeZone: TIME_ZONE, tags })
}

async function tagIdFor(userId: string, name: string) {
  const tag = await prisma.tag.findFirstOrThrow({
    where: { userId, normalizedName: name.toLowerCase() },
  })
  return tag.id
}

describe('tag.findMany', () => {
  it('lists the user’s tags once each with counts of active entries', async () => {
    await createEntryWithTags(userA, ['Work', 'Health'])
    const deleted = await createEntryWithTags(userA, ['work'])
    await userA.entry.delete({ id: deleted.id })

    const tags = await userA.tag.findMany()

    expect(tags.map(({ name, entryCount }) => ({ name, entryCount }))).toEqual([
      { name: 'Health', entryCount: 1 },
      { name: 'Work', entryCount: 1 },
    ])
  })
})

describe('tag.update', () => {
  it('renames a tag', async () => {
    await createEntryWithTags(userA, ['Work'])
    const id = await tagIdFor(TEST_USERS.A, 'Work')

    await userA.tag.update({ id, name: 'Career' })

    const row = await prisma.tag.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ name: 'Career', normalizedName: 'career' })
  })

  it('rejects a rename to another tag’s name, whatever its case', async () => {
    await createEntryWithTags(userA, ['Work', 'Health'])
    const id = await tagIdFor(TEST_USERS.A, 'Health')

    await expectTrpcError(userA.tag.update({ id, name: 'WORK' }), 'CONFLICT')
  })

  it('rejects a rename to the name of a soft-deleted tag', async () => {
    await createEntryWithTags(userA, ['Work', 'Health'])
    await userA.tag.delete({ id: await tagIdFor(TEST_USERS.A, 'Work') })
    const id = await tagIdFor(TEST_USERS.A, 'Health')

    await expectTrpcError(userA.tag.update({ id, name: 'work' }), 'CONFLICT')
  })

  it('allows renaming a tag to its own name in a different case', async () => {
    await createEntryWithTags(userA, ['work'])
    const id = await tagIdFor(TEST_USERS.A, 'work')

    await expect(userA.tag.update({ id, name: 'Work' })).resolves.toEqual({ id, name: 'Work' })
  })

  it('allows two users to have tags with the same name', async () => {
    await createEntryWithTags(userA, ['Work'])
    await createEntryWithTags(userB, ['Health'])
    const id = await tagIdFor(TEST_USERS.B, 'Health')

    await expect(userB.tag.update({ id, name: 'Work' })).resolves.toEqual({ id, name: 'Work' })
  })
})

describe('tag.delete', () => {
  it('soft deletes the tag and hides it from tag lists and entries', async () => {
    const entry = await createEntryWithTags(userA, ['Work', 'Health'])
    const id = await tagIdFor(TEST_USERS.A, 'Work')

    await userA.tag.delete({ id })

    const row = await prisma.tag.findUniqueOrThrow({ where: { id } })
    expect(row.deletedAt).toBeInstanceOf(Date)
    expect((await userA.tag.findMany()).map((tag) => tag.name)).toEqual(['Health'])
    expect((await userA.entry.findOne({ id: entry.id })).tags.map((tag) => tag.name)).toEqual([
      'Health',
    ])
    await expectTrpcError(userA.tag.update({ id, name: 'Other' }), 'NOT_FOUND')
    await expectTrpcError(userA.tag.delete({ id }), 'NOT_FOUND')
  })

  it('restores the same tag when its name is used again', async () => {
    await createEntryWithTags(userA, ['Work'])
    const id = await tagIdFor(TEST_USERS.A, 'Work')
    await userA.tag.delete({ id })

    const entry = await createEntryWithTags(userA, ['work'])

    const row = await prisma.tag.findUniqueOrThrow({ where: { id } })
    expect(row.deletedAt).toBeNull()
    expect((await userA.entry.findOne({ id: entry.id })).tags.map((tag) => tag.id)).toEqual([id])
  })
})

describe('tag isolation', () => {
  it("does not let user B list, rename or delete user A's tags", async () => {
    await createEntryWithTags(userA, ['Work'])
    const id = await tagIdFor(TEST_USERS.A, 'Work')

    expect(await userB.tag.findMany()).toEqual([])
    await expectTrpcError(userB.tag.update({ id, name: 'Hacked' }), 'NOT_FOUND')
    await expectTrpcError(userB.tag.delete({ id }), 'NOT_FOUND')

    const row = await prisma.tag.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ name: 'Work', deletedAt: null })
  })
})
