import { afterEach, describe, it, expect, vi } from 'vitest'

import { mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import OraPageShell from '../OraPageShell.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import { useTransactionFormStore } from '@/core/layout/transactionForm'

/** Makes the window report a phone's width, or a wider one. */
function stubWidth(phone: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: phone,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function mountShell(props: { bare?: boolean; noFab?: boolean } = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(OraPageShell, {
    props,
    slots: { default: '<main>Screen</main>' },
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('OraPageShell', () => {
  it('puts the navigation rail beside a wide screen', () => {
    stubWidth(false)
    const wrapper = mountShell()

    expect(wrapper.find('[aria-label="Expand navigation"]').exists()).toBe(true)
    expect(wrapper.get('nav').text()).not.toContain('My Account')
  })

  it('puts the bottom navigation and the FAB under a phone screen', async () => {
    stubWidth(true)
    const wrapper = mountShell()

    expect(wrapper.find('[aria-label="Expand navigation"]').exists()).toBe(false)
    expect(wrapper.findAllComponents(RouterLinkStub).map((link) => link.text())).toEqual([
      'Home',
      'Transactions',
      'Wallet',
      'Report',
      'Family',
    ])

    await wrapper.get('[aria-label="New transaction"]').trigger('click')
    expect(useTransactionFormStore().isOpen).toBe(true)
  })

  it('can leave the FAB, or the whole navigation, off a phone screen', () => {
    stubWidth(true)
    const withoutFab = mountShell({ noFab: true })
    expect(withoutFab.find('nav').exists()).toBe(true)
    expect(withoutFab.find('[aria-label="New transaction"]').exists()).toBe(false)

    expect(mountShell({ bare: true }).find('nav').exists()).toBe(false)
  })
})

describe('OraSheet drag handle', () => {
  it('asks to be dismissed once it is pulled far enough down', async () => {
    const wrapper = mount(OraSheet, { props: { titleId: 't', title: 'Sheet', overline: 'Test' } })
    const handle = wrapper.get('[data-testid="sheet-handle"]')

    await handle.trigger('pointerdown', { clientY: 0 })
    await handle.trigger('pointermove', { clientY: 40 })
    await handle.trigger('pointerup')
    expect(wrapper.emitted('dismiss')).toBeUndefined()

    await handle.trigger('pointerdown', { clientY: 0 })
    await handle.trigger('pointermove', { clientY: 160 })
    await handle.trigger('pointerup')
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })
})
