import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import OraAvatar from '../OraAvatar.vue'

describe('OraAvatar', () => {
  it('shows the initials when there is no picture', () => {
    const wrapper = mount(OraAvatar, { props: { initials: 'O' } })

    expect(wrapper.text()).toBe('O')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('draws the picture over the initials', () => {
    const wrapper = mount(OraAvatar, { props: { initials: 'O', src: 'https://files/a.jpg' } })

    expect(wrapper.get('img').attributes('src')).toBe('https://files/a.jpg')
  })

  it('falls back to the initials when the picture fails, and tries a new one', async () => {
    const wrapper = mount(OraAvatar, { props: { initials: 'O', src: 'https://files/old.jpg' } })

    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)

    await wrapper.setProps({ src: 'https://files/new.jpg' })
    expect(wrapper.get('img').attributes('src')).toBe('https://files/new.jpg')
  })
})
