import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import QrCode from '../QrCode.vue'

describe('QrCode', () => {
  it('draws the text as dark modules, with a quiet zone around them', () => {
    const wrapper = mount(QrCode, { props: { text: 'uangku-invite:1' } })

    const svg = wrapper.get('svg')
    const [, , width, height] = svg.attributes('viewBox')!.split(' ').map(Number)
    // Version 1 is 21 modules wide; the text is short, so it is no larger than a small version.
    expect(width).toBeGreaterThanOrEqual(21 + 4)
    expect(height).toBe(width)
    expect(wrapper.get('path').attributes('d')).toMatch(/^M\d+ \d+h1v1h-1z/)
  })

  it('draws another code for other text', () => {
    const first = mount(QrCode, { props: { text: 'uangku-invite:1' } })
    const second = mount(QrCode, { props: { text: 'uangku-invite:2' } })

    expect(first.get('path').attributes('d')).not.toBe(second.get('path').attributes('d'))
  })

  it('draws nothing when the text is too long for any QR code', () => {
    const wrapper = mount(QrCode, { props: { text: 'x'.repeat(4000) } })

    expect(wrapper.find('svg').exists()).toBe(false)
  })
})
