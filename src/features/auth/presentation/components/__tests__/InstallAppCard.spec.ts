import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { queuedExpense, queuedTransaction } from '@/features/transaction/__tests__/fakeOutbox'
import type { QueuedTransaction } from '@/features/transaction/domain/model/QueuedTransaction'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import InstallAppCard from '../InstallAppCard.vue'

const app = vi.hoisted(() => ({
  installWay: vi.fn<() => 'prompt' | 'share' | null>(() => null),
  installApp: vi.fn<() => Promise<void>>(async () => {}),
}))
vi.mock('@/core/platform/installApp', () => app)
const queue = vi.hoisted(() => ({}) as { rows: QueuedTransaction[] })
vi.mock('@/features/transaction/outboxDi', async () => {
  const { fakeOutbox } = await import('@/features/transaction/__tests__/fakeOutbox')
  return Object.assign(queue, fakeOutbox())
})

beforeEach(() => {
  setActivePinia(createPinia())
  queue.rows.length = 0
  app.installApp.mockClear()
  app.installWay.mockReturnValue(null)
})

describe('InstallAppCard', () => {
  it('shows nothing when the app is installed or the browser cannot', () => {
    expect(mount(InstallAppCard).text()).toBe('')
  })

  it('installs the app where the browser offers it', async () => {
    app.installWay.mockReturnValue('prompt')
    const wrapper = mount(InstallAppCard)

    expect(wrapper.text()).toContain('Install Orata')
    await wrapper.get('button').trigger('click')
    expect(app.installApp).toHaveBeenCalledOnce()
  })

  it('explains it on an iPhone, but not while something there is not synced', async () => {
    app.installWay.mockReturnValue('share')
    useSessionStore().unlock(user('orata'))
    await useOutboxStore().refresh()
    expect(mount(InstallAppCard).text()).toContain('Add Orata to your Home Screen')

    queue.rows.push(queuedTransaction(queuedExpense('q1')))
    await useOutboxStore().refresh()
    expect(mount(InstallAppCard).text()).toBe('')
  })
})
