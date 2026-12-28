import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { POLICY_SECTIONS } from '../../privacyPolicy'
import PrivacyPolicySheet from '../PrivacyPolicySheet.vue'

enableAutoUnmount(afterEach)

const mountSheet = () => mount(PrivacyPolicySheet, { attachTo: document.body })

describe('PrivacyPolicySheet', () => {
  it('shows every section, listed in the contents', () => {
    const wrapper = mountSheet()
    const titles = POLICY_SECTIONS.map(({ title }) => title)

    expect(wrapper.findAll('nav button').map((button) => button.text())).toEqual(titles)
    expect(wrapper.findAll('section section h3').map((heading) => heading.text())).toEqual(titles)
    expect(wrapper.text()).toContain("We can't read")
    expect(wrapper.text()).toContain('We can see')
    expect(wrapper.text()).toContain('support@orata.id')
  })

  it('goes to the section picked in the contents', async () => {
    const wrapper = mountSheet()
    const section = wrapper.findAll('section section')[2]!.element as HTMLElement
    const scroll = vi.fn<(options?: ScrollIntoViewOptions) => void>()
    section.scrollIntoView = scroll

    await wrapper.findAll('nav button')[2]!.trigger('click')

    expect(document.activeElement).toBe(section)
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
  })

  it('asks to be closed by its close button', async () => {
    const wrapper = mountSheet()

    await wrapper.get('[aria-label="Close"]').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
