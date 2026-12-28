import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { h } from 'vue'
import OraModalSheet from '../OraModalSheet.vue'

enableAutoUnmount(afterEach)

describe('OraModalSheet', () => {
  it('takes the whole height of a phone, a stacked one a step lower', () => {
    const wrapper = mount(OraModalSheet, {
      props: { title: 'Under', overline: '' },
      slots: { default: () => h(OraModalSheet, { title: 'Over', overline: '' }) },
    })

    const sheets = wrapper.findAll('[role="dialog"]')
    expect(sheets.map((sheet) => sheet.attributes('style'))).toEqual([
      expect.stringContaining('--sheet-top: 48px'),
      expect.stringContaining('--sheet-top: 64px'),
    ])
    expect(sheets[0]!.classes()).toContain('max-sm:h-[calc(100%-var(--sheet-top))]')
    expect(wrapper.findAll('[data-testid="scrim"]').map((scrim) => scrim.classes())).toEqual([
      expect.arrayContaining(['opacity-32']),
      expect.arrayContaining(['opacity-8']),
    ])
  })

  it('shows only the edge of the one right under the top one', async () => {
    const wrapper = mount(OraModalSheet, {
      props: { title: 'Under', overline: '', receded: 1 },
    })
    const sheet = wrapper.get('[role="dialog"]')
    expect(sheet.classes()).toContain('sm:scale-94')
    expect(sheet.classes()).not.toContain('invisible')

    await wrapper.setProps({ receded: 2 })
    expect(sheet.classes()).toContain('invisible')
  })
})
