import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import AccountSheet from '../AccountSheet.vue'

const { signOut } = vi.hoisted(() => ({ signOut: vi.fn<() => Promise<void>>(async () => {}) }))
vi.mock('@/features/auth/di', () => ({ authUseCases: { signOut } }))

const USER: User = {
  id: 'u1',
  name: 'Orata Kashi',
  email: 'orata@uangku.com',
  avatar: null,
  isPinEnabled: false,
  family: null,
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  signOut.mockReset()
  signOut.mockResolvedValue(undefined)
})

function mountSheet(user: User = USER) {
  useSessionStore().unlock(user)
  return mount(AccountSheet, { attachTo: document.body })
}

const logoutButton = (wrapper: VueWrapper) =>
  wrapper.findAll('button').find((button) => button.text() === 'Logout')!

describe('AccountSheet', () => {
  it('shows who is signed in', () => {
    const wrapper = mountSheet()

    expect(wrapper.get('[role="dialog"]').attributes('aria-labelledby')).toBeTruthy()
    expect(wrapper.text()).toContain('My Account')
    expect(wrapper.text()).toContain('Orata Kashi')
    expect(wrapper.text()).toContain('orata@uangku.com')
    expect(wrapper.text()).not.toContain('Family owner')
  })

  it('names the role of a user who belongs to a family', () => {
    const wrapper = mountSheet({ ...USER, family: { id: 'f1', role: 'Owner' } })

    expect(wrapper.text()).toContain('Family owner')
  })

  it('lists the account settings; the ones without a screen go nowhere', async () => {
    const wrapper = mountSheet()

    for (const label of [
      'Family',
      'Wallet',
      'Category',
      'Secret Key',
      'Personal Settings',
      'Date Settings',
      'Require PIN',
      'Change Password',
      'Change Secret Key',
      'Privacy Policy',
    ]) {
      expect(wrapper.text()).toContain(label)
    }
    expect(wrapper.get('[role="switch"]').attributes('disabled')).toBeDefined()

    await wrapper.get('a[href="#"]').trigger('click')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('signs out when Logout is pressed', async () => {
    const wrapper = mountSheet()

    await logoutButton(wrapper).trigger('click')
    await flushPromises()

    expect(signOut).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('ignores a second press while the sign-out is on its way', async () => {
    let finish: () => void = () => {}
    signOut.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    const wrapper = mountSheet()

    await logoutButton(wrapper).trigger('click')
    await logoutButton(wrapper).trigger('click')
    expect(logoutButton(wrapper).attributes('aria-busy')).toBe('true')
    expect(signOut).toHaveBeenCalledTimes(1)

    finish()
    await flushPromises()
    expect(logoutButton(wrapper).attributes('aria-busy')).toBe('false')
  })

  it('does not send a second sign-out from a sheet opened again while one is pending', async () => {
    let finish: () => void = () => {}
    signOut.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    const first = mountSheet()
    await logoutButton(first).trigger('click')
    first.unmount()

    const second = mountSheet()
    expect(logoutButton(second).attributes('aria-busy')).toBe('true')
    await logoutButton(second).trigger('click')
    expect(signOut).toHaveBeenCalledTimes(1)

    finish()
    await flushPromises()
    expect(logoutButton(second).attributes('aria-busy')).toBe('false')
  })

  it('tells a sheet opened again that the sign-out failed while it was closed', async () => {
    let fail: (error: Error) => void = () => {}
    signOut.mockReturnValue(new Promise<void>((_, reject) => (fail = reject)))
    const first = mountSheet()
    await logoutButton(first).trigger('click')
    first.unmount()

    fail(new AuthFailure({ kind: 'unreachable' }))
    await flushPromises()

    const second = mountSheet()
    expect(second.get('[role="alert"]').text()).toContain("couldn't reach Uangku")
    expect(logoutButton(second).attributes('aria-busy')).toBe('false')

    // The retry is allowed, and clears the message once it starts.
    signOut.mockResolvedValue(undefined)
    await logoutButton(second).trigger('click')
    await flushPromises()
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(second.find('[role="alert"]').exists()).toBe(false)
  })

  it('stays open and says why when the sign-out fails, and can be tried again', async () => {
    signOut.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    const wrapper = mountSheet()

    await logoutButton(wrapper).trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain("couldn't reach Uangku")
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

    await logoutButton(wrapper).trigger('click')
    await flushPromises()
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('words an unexpected failure plainly', async () => {
    signOut.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountSheet()

    await logoutButton(wrapper).trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('Something went wrong. Try again.')
  })

  it('asks to close with Escape and with the close button', async () => {
    const wrapper = mountSheet()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.get('[aria-label="Close"]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(2)
  })
})
