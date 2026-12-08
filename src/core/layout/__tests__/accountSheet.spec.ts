import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useAccountSheetStore } from '@/core/layout/accountSheet'
import { useSessionStore } from '@/core/session/sessionStore'
import OraHeaderActions from '../OraHeaderActions.vue'

enableAutoUnmount(afterEach)

beforeEach(() => setActivePinia(createPinia()))

describe('accountSheet store', () => {
  it('opens and closes, and counts as an open overlay while it is open', () => {
    const sheet = useAccountSheetStore()
    const overlays = useOverlayStore()
    expect(sheet.isOpen).toBe(false)

    sheet.open()
    expect(sheet.isOpen).toBe(true)
    expect(overlays.isOpen).toBe(true)

    sheet.close()
    expect(sheet.isOpen).toBe(false)
    expect(overlays.isOpen).toBe(false)
  })

  it('is closed by the back gesture like any overlay', () => {
    const sheet = useAccountSheetStore()
    sheet.open()

    useOverlayStore().closeTop()
    expect(sheet.isOpen).toBe(false)
  })
})

describe('OraHeaderActions account button', () => {
  it('opens the My Account sheet', async () => {
    useSessionStore().unlock({
      id: 'u1',
      name: 'Orata Kashi',
      email: 'orata@uangku.com',
      avatar: null,
      isPinEnabled: false,
      family: null,
    })
    const wrapper = mount(OraHeaderActions)
    const button = wrapper.get('[aria-label="Account, Orata Kashi"]')

    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('aria-haspopup')).toBe('dialog')
    expect(button.text()).toBe('O')

    await button.trigger('click')
    expect(useAccountSheetStore().isOpen).toBe(true)
  })
})
