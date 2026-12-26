import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { reportAnswer, reportDevice, reportNoAnswer } from '@/core/network/connection'
import AppNotices from '../AppNotices.vue'
import { applyUpdate, updateReady } from '../serviceWorker'

vi.mock('../serviceWorker', async () => {
  const { ref } = await import('vue')
  return { updateReady: ref(false), applyUpdate: vi.fn<() => void>() }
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
