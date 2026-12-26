import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { reportAnswer, reportDevice, reportNoAnswer } from '@/core/network/connection'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { queuedExpense, queuedTransaction } from '@/features/transaction/__tests__/fakeOutbox'
import type { QueuedTransaction } from '@/features/transaction/domain/model/QueuedTransaction'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import AppNotices from '../AppNotices.vue'
import { applyUpdate, updateReady } from '../serviceWorker'

vi.mock('@/core/platform/outboxLock', () => ({
  canLockOutbox: () => true,
  withOutboxLock: (_userId: string, task: () => Promise<unknown>) => task(),
}))
vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const queue = vi.hoisted(() => ({}) as { rows: QueuedTransaction[] })
vi.mock('@/features/transaction/outboxDi', async () => {
  const { fakeOutbox } = await import('@/features/transaction/__tests__/fakeOutbox')
  return Object.assign(queue, fakeOutbox())
})
vi.mock('../serviceWorker', async () => {
  const { ref } = await import('vue')
  return { updateReady: ref(false), applyUpdate: vi.fn<() => void>() }
})

beforeEach(() => {
  setActivePinia(createPinia())
  queue.rows.length = 0
})
afterEach(() => {
  reportAnswer()
  updateReady.value = false
})

describe('AppNotices', () => {
  it('says why the backend cannot be reached, until it can', async () => {
    const wrapper = mount(AppNotices)
    expect(wrapper.text()).toBe('')

    reportNoAnswer()
    await nextTick()
    expect(wrapper.text()).toContain("We can't reach Orata")

    reportDevice(false)
    await nextTick()
    expect(wrapper.text()).toContain("You're offline")

    reportAnswer()
    await nextTick()
    expect(wrapper.text()).toBe('')
  })

  it("says from when this device's copy is, and offers to try again", async () => {
    const copies = useSavedCopiesStore()
    copies.show('wallets', new Date(2025, 0, 5, 14, 5).getTime())
    const wrapper = mount(AppNotices)
    // The answer is on its way.
    expect(wrapper.text()).toBe('')

    reportDevice(false)
    await nextTick()
    expect(wrapper.text()).toContain('Showing what this device saved on 5 Jan 2025 at 14:05.')

    copies.fail('wallets')
    reportAnswer()
    await nextTick()
    expect(wrapper.text()).toContain("Couldn't get the latest.")
    const refresh = vi.spyOn(copies, 'refresh')
    await wrapper.get('button').trigger('click')
    expect(refresh).toHaveBeenCalledOnce()

    copies.settle('wallets')
    await nextTick()
    expect(wrapper.text()).toBe('')
  })

  it('names the day of the copy once the day is over', async () => {
    vi.useFakeTimers({ now: new Date(2025, 0, 5, 23, 59) })
    useSavedCopiesStore().show('wallets', Date.now())
    reportDevice(false)
    const wrapper = mount(AppNotices)
    expect(wrapper.text()).toContain('today at 23:59')

    await vi.advanceTimersByTimeAsync(60_000)
    vi.useRealTimers()
    expect(wrapper.text()).toContain('on 5 Jan 2025 at 23:59')
    wrapper.unmount()
  })

  it('counts what waits to be synced, and says when some could not be', async () => {
    useSessionStore().unlock(user('orata'))
    reportDevice(false)
    const wrapper = mount(AppNotices)
    expect(wrapper.text()).toContain('What you record is saved on this device and syncs later.')

    queue.rows.push(queuedTransaction(queuedExpense('q1')), queuedTransaction(queuedExpense('q2')))
    await useOutboxStore().refresh()
    await nextTick()
    expect(wrapper.text()).toContain('2 transactions not synced yet.')

    queue.rows[1]!.state = 'failed'
    await useOutboxStore().refresh()
    reportAnswer()
    await nextTick()
    expect(wrapper.text()).toContain("1 transaction couldn't sync. Open it to see why.")
    await wrapper.get('button').trigger('click')
    expect(queue.rows[1]!.state).toBe('pending')
  })

  it('leaves a new version to the user', async () => {
    updateReady.value = true
    const wrapper = mount(AppNotices)
    const button = (name: string) => wrapper.findAll('button').find((item) => item.text() === name)!

    await button('Reload').trigger('click')
    expect(applyUpdate).toHaveBeenCalledOnce()

    await button('Later').trigger('click')
    expect(wrapper.text()).toBe('')
  })
})
