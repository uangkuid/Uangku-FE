import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CategoryIcon from '../CategoryIcon.vue'
import { categoryKeyFor } from '../categoryIcons'

describe('CategoryIcon', () => {
  it('draws the vector icon without a picture', () => {
    const wrapper = mount(CategoryIcon, { props: { category: 'food', src: null } })

    expect(wrapper.find('svg').exists()).toBe(true)
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('shows the picture, and the vector icon when it cannot be loaded', async () => {
    const wrapper = mount(CategoryIcon, {
      props: { category: 'food', src: 'https://files.test/old.png' },
    })
    expect(wrapper.get('img').attributes('src')).toBe('https://files.test/old.png')
    expect(wrapper.find('svg').exists()).toBe(false)

    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(true)

    // A new address gets its own try.
    await wrapper.setProps({ src: 'https://files.test/new.png' })
    expect(wrapper.get('img').attributes('src')).toBe('https://files.test/new.png')
  })

  it("finds the vector icon of the backend's category names", () => {
    expect(categoryKeyFor('Other Income')).toBe('other-income')
    expect(categoryKeyFor('Telecommunication')).toBe('telecommunication')
    expect(categoryKeyFor('Gasoline')).toBe('others')
    expect(categoryKeyFor('constructor')).toBe('others')
  })
})
