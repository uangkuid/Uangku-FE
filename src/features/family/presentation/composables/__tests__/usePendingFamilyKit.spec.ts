import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, shallowRef } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useFamilyStore } from '../../stores/family'
import { usePendingFamilyKit } from '../usePendingFamilyKit'

vi.mock('@/features/family/di', () => ({}))

const router = vi.hoisted(() => ({
  push: vi.fn<(to: unknown) => Promise<unknown>>(),
  currentRoute: { value: { fullPath: '/' } },
}))
vi.mock('vue-router', () => ({ useRouter: () => router }))

const Host = defineComponent({
  setup() {
    usePendingFamilyKit()
    return () => null
  },
})

/** Whether a reload would ask first. */
const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

beforeEach(() => {
  setActivePinia(createPinia())
  router.push.mockReset().mockResolvedValue(undefined)
  router.currentRoute = shallowRef({ fullPath: '/' })
})

describe('usePendingFamilyKit', () => {
  it('warns about a reload from the start of a replacement until the kit opens', async () => {
    const wrapper = mount(Host)
    const family = useFamilyStore()
    expect(warns()).toBe(false)

    family.replacingSecret = true
    expect(warns()).toBe(true)
    family.replacingSecret = false
    family.secretWaiting = true
    expect(warns()).toBe(true)

    await flushPromises()
    expect(router.push).toHaveBeenCalledWith({ name: 'family-kit' })
    expect(family.secretWaiting).toBe(false)
    wrapper.unmount()
  })

  it('waits for the sheets to close', async () => {
    const wrapper = mount(Host)
    const overlays = useOverlayStore()
    const close = vi.spyOn(overlays, 'isOpen', 'get')
    close.mockReturnValue(true)
    useFamilyStore().secretWaiting = true
    await flushPromises()

    expect(router.push).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
