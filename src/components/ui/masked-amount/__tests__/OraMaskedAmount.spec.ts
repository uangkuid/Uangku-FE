import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mount } from '@vue/test-utils'
import OraMaskedAmount from '../OraMaskedAmount.vue'

function mountAmount(masked: boolean) {
  return mount(OraMaskedAmount, {
    props: { value: 'Rp 1.250.000', mask: 'Rp ••••••', masked },
  })
}

describe('OraMaskedAmount', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const directions = (wrapper: ReturnType<typeof mountAmount>) =>
    wrapper.findAll('[data-testid="reel"]').map((reel) => reel.attributes('data-direction'))

  it('does not roll before the state changes', () => {
    const wrapper = mountAmount(false)

    expect(wrapper.text()).toBe('Rp 1.250.000')
    expect(directions(wrapper)).toEqual([])
  })

  it('rolls upward from the mask when revealed, then rests', async () => {
    const wrapper = mountAmount(true)

    await wrapper.setProps({ masked: false })
    expect(directions(wrapper)).toEqual(Array(9).fill('up'))

    await vi.runAllTimersAsync()
    expect(directions(wrapper)).toEqual([])
    expect(wrapper.text()).toBe('Rp 1.250.000')
  })

  it('rolls downward to the mask when hidden, then rests', async () => {
    const wrapper = mountAmount(false)

    await wrapper.setProps({ masked: true })
    expect(directions(wrapper)).toEqual(Array(9).fill('down'))
    expect(wrapper.get('span > span').text()).toBe('Rp ••••••')

    await vi.runAllTimersAsync()
    expect(directions(wrapper)).toEqual([])
    expect(wrapper.text()).toBe('Rp ••••••')
  })

  it('turns around when the state flips in the middle of a roll', async () => {
    const wrapper = mountAmount(false)

    await wrapper.setProps({ masked: true })
    await wrapper.setProps({ masked: false })

    expect(directions(wrapper)).toEqual(Array(9).fill('up'))
  })
})
