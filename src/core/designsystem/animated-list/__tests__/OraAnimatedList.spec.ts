import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'

import OraAnimatedList from '../OraAnimatedList.vue'

const Harness = defineComponent({
  props: { items: { type: Array<string>, required: true } },
  setup: (props) => () =>
    h(OraAnimatedList, null, () => props.items.map((item) => h('li', { key: item }, item))),
})

describe('OraAnimatedList', () => {
  it('pins every leaving item where it was', async () => {
    const wrapper = mount(Harness, {
      props: { items: ['a', 'b', 'c'] },
      global: { stubs: { 'transition-group': false } },
    })
    const items = wrapper.findAll('li').map((li) => li.element as HTMLElement)
    // jsdom has no layout. An item that is already out of the flow would move the ones after it.
    items.forEach((item, index) => {
      Object.defineProperty(item, 'offsetTop', {
        get: () => (items.slice(0, index).some((other) => other.style.top) ? 0 : index * 10),
      })
    })

    await wrapper.setProps({ items: ['c'] })
    await nextTick()

    expect(items.map((item) => item.style.top)).toEqual(['0px', '10px', ''])
  })
})
