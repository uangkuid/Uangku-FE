import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { reportAnswer, reportNoAnswer } from '@/core/network/connection'
import { useSessionStore } from '@/core/session/sessionStore'
import type { User } from '@/core/model'
import { offlineCache } from '../OfflineCache'
import { useSavedCopiesStore } from '../savedCopies'

vi.mock('../OfflineCache', () => ({ offlineCache: { available: true } }))

const USER: User = {
  id: 'u1',
  name: 'Orata',
  email: 'orata@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.assign(offlineCache, { available: true })
  reportAnswer()
  useSessionStore().setAccessToken('token')
  useSessionStore().unlock(USER)
})
afterEach(() => reportAnswer())

it('knows the oldest copy on show, until all are answered or the user leaves', () => {
  const copies = useSavedCopiesStore()
  copies.show('wallets', 200)
  copies.show('transactions', 100)
  expect([copies.since, copies.failed]).toEqual([100, false])

  copies.fail('wallets')
  copies.settle('transactions')
  expect([copies.since, copies.failed]).toEqual([200, true])

  useSessionStore().clear()
  expect([copies.since, copies.failed]).toEqual([null, false])
})

it('reads again once the server answers and knows the user, and when asked to', async () => {
  const session = useSessionStore()
  const copies = useSavedCopiesStore()
  const read = vi.fn<() => void>()
  copies.onRefresh(read)

  session.accessToken = null
  reportNoAnswer()
  await nextTick()
  reportAnswer()
  await nextTick()
  expect(read).not.toHaveBeenCalled()

  session.setAccessToken('token')
  await nextTick()
  expect(read).toHaveBeenCalledTimes(1)

  copies.refresh()
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
})

it('leaves everything as it was on a device without copies', async () => {
  Object.assign(offlineCache, { available: false })
  const copies = useSavedCopiesStore()
  const read = vi.fn<() => void>()
  copies.onRefresh(read)
  reportNoAnswer()
  await nextTick()
  expect(copies.missingText('Failed')).toBe('Failed')
  reportAnswer()
  await nextTick()
  expect(read).not.toHaveBeenCalled()
})

it('says that a list is not on this device only while the server is away', () => {
  const copies = useSavedCopiesStore()
  expect(copies.missingText('Failed')).toBe('Failed')
  reportNoAnswer()
  expect(copies.missingText('Failed')).toContain("isn't saved on this device")
})
