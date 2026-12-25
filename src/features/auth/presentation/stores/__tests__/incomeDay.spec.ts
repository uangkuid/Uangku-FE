import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import type { IncomeDay } from '@/features/auth/domain/model/IncomeDay'
import { useIncomeDayStore } from '../incomeDay'

const readIncomeDay = vi.hoisted(() => vi.fn<() => Promise<IncomeDay>>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { readIncomeDay } }))

const user = (id: string) => ({
  id,
  name: 'Orata',
  email: 'orata@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
})

beforeEach(() => {
  setActivePinia(createPinia())
  readIncomeDay.mockReset().mockResolvedValue({ state: 'set', day: 25 })
  useSessionStore().unlock(user('u1'))
})

describe('incomeDay store', () => {
  it('is not settled until the day is read, and reads it once', async () => {
    const store = useIncomeDayStore()
    const first = store.load()
    expect(store.ready).toBe(false)
    void store.load()
    await first
    await store.load()

    expect([store.ready, store.startDay]).toEqual([true, 25])
    expect(readIncomeDay).toHaveBeenCalledTimes(1)
  })

  it.each<IncomeDay>([{ state: 'unset' }, { state: 'unreadable' }])(
    'starts a month on the 1st when the day is $state',
    async (stored) => {
      readIncomeDay.mockResolvedValue(stored)
      const store = useIncomeDayStore()
      await store.load()

      expect([store.ready, store.startDay]).toEqual([true, 1])
    },
  )

  it('falls back to the 1st when the read fails, and asks again next time', async () => {
    readIncomeDay.mockRejectedValueOnce(new Error('offline'))
    const store = useIncomeDayStore()
    await store.load()
    expect([store.ready, store.startDay]).toEqual([true, 1])

    await store.load()
    expect(store.startDay).toBe(25)
  })

  it('keeps a day saved while the read ran', async () => {
    const store = useIncomeDayStore()
    const reading = store.load()
    store.set('u1', 10)
    await reading

    expect(store.startDay).toBe(10)
  })

  it("lets an earlier account's late answer pass", async () => {
    let fail: (error: Error) => void = () => {}
    readIncomeDay.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    const store = useIncomeDayStore()
    const first = store.load()
    useSessionStore().unlock(user('u2'))
    const second = store.load()
    fail(new Error('the keys changed'))
    await Promise.all([first, second])

    expect([store.ready, store.startDay]).toEqual([true, 25])
  })

  it('does not show one account the day of another', async () => {
    const store = useIncomeDayStore()
    await store.load()
    useSessionStore().unlock(user('u2'))

    expect([store.ready, store.startDay]).toEqual([false, 1])
    store.set('u1', 9)
    expect(store.startDay).toBe(1)
  })
})
