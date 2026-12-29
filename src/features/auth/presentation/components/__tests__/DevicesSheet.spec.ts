import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import type { DeviceSession } from '@/features/auth/domain/model/DeviceSession'
import DevicesSheet from '../DevicesSheet.vue'

const { list, signOut, signOutOthers } = vi.hoisted(() => ({
  list: vi.fn<() => Promise<DeviceSession[]>>(),
  signOut: vi.fn<(id: string) => Promise<void>>(),
  signOutOthers: vi.fn<() => Promise<void>>(),
}))
vi.mock('@/features/auth/di', () => ({ deviceUseCases: { list, signOut, signOutOthers } }))

const signedInAt = new Date(2026, 11, 2, 9, 0).getTime()
const HERE: DeviceSession = {
  id: 'here',
  name: 'Chrome on Windows',
  type: 'computer',
  current: true,
  signedInAt,
  lastActiveAt: signedInAt,
}
const PHONE: DeviceSession = {
  id: 'phone',
  name: 'Safari on iPhone',
  type: 'phone',
  current: false,
  signedInAt,
  lastActiveAt: signedInAt,
}
const UNNAMED: DeviceSession = { ...PHONE, id: 'unnamed', name: null, type: null }

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  list.mockReset()
  signOut.mockReset()
  signOutOthers.mockReset()
  signOut.mockResolvedValue(undefined)
  signOutOthers.mockResolvedValue(undefined)
})

async function mountSheet(devices: DeviceSession[] = [HERE, PHONE, UNNAMED]) {
  list.mockResolvedValue(devices)
  const wrapper = mount(DevicesSheet, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

// The dialog is teleported to the body.
const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
const button = (label: string, root: ParentNode = document.body) =>
  [...root.querySelectorAll('button')].find(
    (candidate) =>
      (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === label,
  )!

async function press(label: string, root?: ParentNode) {
  button(label, root).click()
  await flushPromises()
}

describe('DevicesSheet', () => {
  it('lists this device apart from the others', async () => {
    const wrapper = await mountSheet()

    const [own, others] = wrapper.findAll('ul')
    expect(own!.text()).toContain('Chrome on Windows')
    expect(own!.text()).toContain('Active now · Signed in 2 Dec 2026')
    // This one signs out with Logout.
    expect(own!.find('button').exists()).toBe(false)
    expect(others!.findAll('li').map((row) => row.text())).toEqual([
      expect.stringContaining('Safari on iPhone'),
      expect.stringContaining('Unknown device'),
    ])
  })

  it('offers no sign-out when only this device is signed in', async () => {
    const wrapper = await mountSheet([HERE])

    expect(wrapper.text()).toContain('No other devices are signed in.')
    expect(wrapper.text()).not.toContain('Sign out all other devices')
  })

  it('signs a device out only after it was confirmed', async () => {
    const wrapper = await mountSheet()

    await press('Sign out Safari on iPhone')
    expect(dialog()!.textContent).toContain('Sign out Safari on iPhone?')
    await press('Cancel', dialog()!)
    expect(dialog()).toBeNull()
    expect(signOut).not.toHaveBeenCalled()

    await press('Sign out Safari on iPhone')
    list.mockResolvedValue([HERE, UNNAMED])
    await press('Sign out', dialog()!)

    expect(signOut).toHaveBeenCalledExactlyOnceWith('phone')
    expect(dialog()).toBeNull()
    expect(wrapper.text()).not.toContain('Safari on iPhone?')
    expect(wrapper.findAll('ul')[1]!.text()).not.toContain('Safari on iPhone')
    expect(wrapper.get('[role="status"]').text()).toBe('Signed out Safari on iPhone.')
    // The list is read again, not only edited.
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('signs out every other device, saying how many', async () => {
    const wrapper = await mountSheet()

    await press('Sign out all other devices')
    expect(dialog()!.textContent).toContain('2 devices are signed out the next time they connect.')
    list.mockResolvedValue([HERE])
    await press('Sign out all', dialog()!)

    expect(signOutOthers).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('No other devices are signed in.')
  })

  it('keeps the dialog until the server answers', async () => {
    await mountSheet()
    let answer = () => {}
    signOut.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)))

    await press('Sign out Safari on iPhone')
    await press('Sign out', dialog()!)

    expect(button('Sign out', dialog()!).disabled).toBe(true)
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    // What Back does.
    useOverlayStore().closeTop()
    await flushPromises()
    expect(dialog()).not.toBeNull()

    answer()
    await flushPromises()
    expect(dialog()).toBeNull()
  })

  it('says so when a sign-out fails, and reads the list again', async () => {
    const wrapper = await mountSheet()
    signOut.mockRejectedValue(new AuthFailure({ kind: 'unreachable' }))

    await press('Sign out Safari on iPhone')
    await press('Sign out', dialog()!)

    expect(dialog()).toBeNull()
    expect(wrapper.get('[role="alert"]').text()).toContain("We couldn't reach Orata.")
    expect(wrapper.findAll('ul')[1]!.text()).toContain('Safari on iPhone')
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('offers to try again when the list cannot be read', async () => {
    list.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    list.mockResolvedValue([HERE])
    const wrapper = mount(DevicesSheet, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain("We couldn't reach Orata.")
    await press('Retry')

    expect(wrapper.text()).toContain('Chrome on Windows')
  })
})
