import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  RouterLinkStub,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import type { IncomeDay } from '@/features/auth/domain/model/IncomeDay'
import { queuedExpense, queuedTransaction } from '@/features/transaction/__tests__/fakeOutbox'
import type { QueuedTransaction } from '@/features/transaction/domain/model/QueuedTransaction'
import type { OutboxRepository } from '@/features/transaction/domain/OutboxRepository'
import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import AccountSheet from '../AccountSheet.vue'

const queue = vi.hoisted(
  () => ({}) as { rows: QueuedTransaction[]; outboxRepository: OutboxRepository },
)
vi.mock('@/features/transaction/outboxDi', async () => {
  const { fakeOutbox } = await import('@/features/transaction/__tests__/fakeOutbox')
  return Object.assign(queue, fakeOutbox())
})

const { signOut, updateAvatar, updateName, readIncomeDay, updateIncomeDay } = vi.hoisted(() => ({
  readIncomeDay: vi.fn<() => Promise<IncomeDay>>(),
  updateIncomeDay: vi.fn<(day: number) => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(async () => {}),
  updateAvatar: vi.fn<(photo: Blob) => Promise<string>>(async () => 'https://files/new.jpg'),
  updateName: vi.fn<(name: string) => Promise<void>>(async () => {}),
}))
const ownSafetyNumber = vi.hoisted(() => vi.fn<() => Promise<{ safetyNumber: string }>>())
vi.mock('@/features/family/di', () => ({ familyKeyUseCases: { ownSafetyNumber } }))
const { requestCode, enable, disable } = vi.hoisted(() => ({
  requestCode: vi.fn<() => Promise<{ email: string; uuid: string }>>(),
  disable: vi.fn<() => Promise<void>>(),
  enable: vi.fn<() => Promise<'enabled' | 'alreadyEnabled'>>(),
}))
const { secretKey, writeKit, downloadFile } = vi.hoisted(() => ({
  secretKey: vi.fn<() => string | null>(),
  writeKit: vi.fn<(kit: unknown) => Blob>(() => new Blob(['pdf'])),
  downloadFile: vi.fn<(blob: Blob, name: string) => void>(),
}))
vi.mock('@/features/auth/di', () => ({
  authUseCases: { signOut, updateAvatar, updateName, readIncomeDay, updateIncomeDay, secretKey },
  pinUseCases: { requestCode, enable, disable },
}))
vi.mock('@/features/auth/presentation/emergencyKitPdf', () => ({
  EMERGENCY_KIT_FILE: 'Orata-Emergency-Kit.pdf',
  loadEmergencyKitWriter: async () => writeKit,
}))
vi.mock('@/core/platform/files', () => ({ downloadFile }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ resolve: () => ({ href: '/login' }) }),
}))

const { decodePhoto } = vi.hoisted(() => ({
  decodePhoto: vi.fn<(file: Blob) => Promise<unknown>>(),
}))
vi.mock('@/features/auth/presentation/photoCanvas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/auth/presentation/photoCanvas')>()),
  decodePhoto,
  // jsdom has no canvas.
  exportCrop: vi.fn<() => Promise<Blob>>(async () => new Blob(['x'], { type: 'image/jpeg' })),
  drawCrop: vi.fn<() => void>(),
}))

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
  queue.rows.length = 0
  signOut.mockReset()
  signOut.mockResolvedValue(undefined)
  updateAvatar.mockReset()
  updateAvatar.mockResolvedValue('https://files/new.jpg')
  updateName.mockReset()
  updateName.mockResolvedValue(undefined)
  readIncomeDay.mockReset()
  readIncomeDay.mockResolvedValue({ state: 'set', day: 25 })
  updateIncomeDay.mockReset()
  updateIncomeDay.mockResolvedValue(undefined)
  secretKey.mockReset()
  secretKey.mockReturnValue('ORATA-ABC123-DEF456-GH789-JK012-MN345')
  writeKit.mockClear()
  downloadFile.mockClear()
  decodePhoto.mockReset()
  decodePhoto.mockResolvedValue({ width: 800, height: 600 })
})

function mountSheet(user: User = USER) {
  useSessionStore().unlock(user)
  return mount(AccountSheet, {
    attachTo: document.body,
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

const logoutButton = (wrapper: VueWrapper) =>
  wrapper.findAll('button').find((button) => button.text() === 'Logout')!

async function openSecretKey(wrapper: VueWrapper) {
  await wrapper
    .findAll('button')
    .find((button) => button.text() === 'Secret Key')!
    .trigger('click')
  await flushPromises()
}

// The sheet is teleported to the body.
const downloadButton = () =>
  [...document.body.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Download Emergency Kit',
  )!

describe('AccountSheet', () => {
  it('switches this device to the dark theme', async () => {
    const wrapper = mountSheet()
    const label = wrapper.findAll('span[id]').find((span) => span.text() === 'Dark Mode')!
    const toggle = wrapper.get(`[role="switch"][aria-labelledby="${label.attributes('id')}"]`)
    expect(toggle.attributes('aria-checked')).toBe('false')

    await toggle.trigger('click')

    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('uangku.theme')).toBe('dark')
    localStorage.clear()
  })

  it('shows who is signed in', () => {
    const wrapper = mountSheet()

    expect(wrapper.get('[role="dialog"]').attributes('aria-labelledby')).toBeTruthy()
    expect(wrapper.text()).toContain('My Account')
    expect(wrapper.text()).toContain('Orata Kashi')
    expect(wrapper.text()).toContain('orata@uangku.com')
    expect(wrapper.text()).not.toContain('Family owner')
  })

  it('shows the Secret Key masked, and reveals it on request', async () => {
    const wrapper = mountSheet()

    await openSecretKey(wrapper)

    const field = () => document.body.querySelector<HTMLTextAreaElement>('textarea[readonly]')!
    expect(field().value).toBe('ORATA-••••••-••••••-•••••-•••••-•••••')
    document.body.querySelector<HTMLButtonElement>('[aria-label="Show Secret Key"]')!.click()
    await flushPromises()
    expect(field().value).toBe('ORATA-ABC123-DEF456-GH789-JK012-MN345')
  })

  it('downloads the Emergency Kit again', async () => {
    const wrapper = mountSheet()
    await openSecretKey(wrapper)

    downloadButton().click()
    await flushPromises()

    expect(writeKit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: USER.name,
        email: USER.email,
        secretKey: 'ORATA-ABC123-DEF456-GH789-JK012-MN345',
        signInUrl: `${window.location.origin}/login`,
      }),
    )
    expect(downloadFile).toHaveBeenCalledWith(expect.any(Blob), 'Orata-Emergency-Kit.pdf')
  })

  it('makes no Emergency Kit once the session ended while it was being prepared', async () => {
    const wrapper = mountSheet()
    await openSecretKey(wrapper)

    downloadButton().click()
    secretKey.mockReturnValue(null)
    await flushPromises()

    expect(writeKit).not.toHaveBeenCalled()
    expect(downloadFile).not.toHaveBeenCalled()
  })

  it('makes no Emergency Kit once the sheet was closed while it was being prepared', async () => {
    const wrapper = mountSheet()
    await openSecretKey(wrapper)

    downloadButton().click()
    wrapper.unmount()
    await flushPromises()

    expect(downloadFile).not.toHaveBeenCalled()
  })

  it('says so when the Emergency Kit cannot be made', async () => {
    writeKit.mockImplementationOnce(() => {
      throw new Error('no library')
    })
    const wrapper = mountSheet()
    await openSecretKey(wrapper)

    downloadButton().click()
    await flushPromises()

    expect(document.body.textContent).toContain("Couldn't make your Emergency Kit")
    expect(downloadFile).not.toHaveBeenCalled()
  })

  it('shows the safety number of a user who belongs to a family', async () => {
    ownSafetyNumber.mockResolvedValue({ safetyNumber: '1'.repeat(60) })
    const wrapper = mountSheet({ ...USER, family: { id: 'f1', role: 'Member' } })

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'My Safety Number')!
      .trigger('click')
    await flushPromises()

    expect(ownSafetyNumber).toHaveBeenCalled()
  })

  it('has no safety number to show without a family', () => {
    expect(mountSheet().text()).not.toContain('My Safety Number')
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
      'Dark Mode',
      'Require PIN',
      'Change Password',
      'Change Secret Key',
      'Devices',
      'Privacy Policy',
    ]) {
      expect(wrapper.text()).toContain(label)
    }
    // Dark Mode, then Require PIN.
    expect(wrapper.findAll('[role="switch"]')[1]!.attributes('disabled')).toBeUndefined()

    await wrapper.get('a[href="#"]').trigger('click')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('opens the Privacy Policy over the account sheet', async () => {
    const wrapper = mountSheet()

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Privacy Policy')!
      .trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('Who we are')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it.each([
    ['Family', 'family'],
    ['Wallet', 'wallets'],
  ])('opens the %s screen and closes', async (label, name) => {
    const wrapper = mountSheet()
    const link = wrapper
      .findAllComponents(RouterLinkStub)
      .find((candidate) => candidate.text() === label)!

    expect(link.props('to')).toEqual({ name })
    await link.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('signs out when Logout is pressed', async () => {
    const wrapper = mountSheet()
    await flushPromises()

    await logoutButton(wrapper).trigger('click')
    await flushPromises()

    expect(signOut).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('asks before a sign-out that would lose what is not synced', async () => {
    queue.rows.push(queuedTransaction(queuedExpense('q1')))
    const wrapper = mountSheet()
    await flushPromises()
    expect(wrapper.text()).toContain('1 transaction not synced')

    await logoutButton(wrapper).trigger('click')
    await flushPromises()
    const press = async (label: string) => {
      const buttons = [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')]
      buttons.find((button) => button.textContent?.trim() === label)!.click()
      await flushPromises()
    }
    // Signed in without a token yet: there is nothing to sync with.
    await press('Stay signed in')
    expect(signOut).not.toHaveBeenCalled()
    expect(queue.rows).toHaveLength(1)

    signOut.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    await logoutButton(wrapper).trigger('click')
    await flushPromises()
    await press('Sign out and delete')
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(queue.rows).toHaveLength(1)

    await logoutButton(wrapper).trigger('click')
    await flushPromises()
    await press('Sign out and delete')
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(queue.rows).toHaveLength(0)
  })

  it.each([
    ['hidden', "They won't sync"],
    ['kept', 'They may sync'],
  ] as const)(
    'deletes only what the dialog was about, and says when it is %s',
    async (outcome, said) => {
      queue.rows.push(queuedTransaction(queuedExpense('q1')))
      const wrapper = mountSheet()
      await flushPromises()
      signOut.mockImplementationOnce(async () => {
        // Another tab records one meanwhile.
        queue.rows.push(queuedTransaction(queuedExpense('q2')))
        useSessionStore().clear()
      })
      const clear = vi.spyOn(queue.outboxRepository, 'clear').mockResolvedValueOnce(outcome)
      await logoutButton(wrapper).trigger('click')
      await flushPromises()
      const buttons = [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')]
      buttons.find((button) => button.textContent?.trim() === 'Sign out and delete')!.click()
      await flushPromises()
      expect(clear).toHaveBeenCalledWith('u1', ['q1'])
      expect(useSessionStore().notice).toContain(said)
      clear.mockRestore()
    },
  )

  it('does not take a queue it cannot read for an empty one', async () => {
    const list = vi.spyOn(queue.outboxRepository, 'list').mockRejectedValue(new Error('no'))
    const wrapper = mountSheet()
    await flushPromises()
    await logoutButton(wrapper).trigger('click')
    await flushPromises()
    list.mockRestore()
    expect(signOut).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(
      'This device may have some that aren’t synced',
    )
  })

  it('lets go of what can no longer be opened, sent or not', async () => {
    queue.rows.push(queuedTransaction(null, { attempted: true }))
    const wrapper = mountSheet()
    await flushPromises()
    expect(wrapper.text()).toContain('can’t be opened with your current keys')
    const drop = wrapper.findAll('button').find((item) => item.text() === 'Delete the unopened')!
    await drop.trigger('click')
    await flushPromises()
    expect(useOutboxStore().entries).toEqual([])
    expect(wrapper.text()).not.toContain('not synced')
  })

  it('ignores a second press while the sign-out is on its way', async () => {
    let finish: () => void = () => {}
    signOut.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    const wrapper = mountSheet()
    await flushPromises()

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
    await flushPromises()
    await logoutButton(first).trigger('click')
    first.unmount()

    const second = mountSheet()
    await flushPromises()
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
    await flushPromises()
    await logoutButton(first).trigger('click')
    first.unmount()

    fail(new AuthFailure({ kind: 'unreachable' }))
    await flushPromises()

    const second = mountSheet()
    expect(second.get('[role="alert"]').text()).toContain("couldn't reach Orata")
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
    await flushPromises()

    await logoutButton(wrapper).trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain("couldn't reach Orata")
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

    await logoutButton(wrapper).trigger('click')
    await flushPromises()
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('words an unexpected failure plainly', async () => {
    signOut.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountSheet()
    await flushPromises()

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

  describe('personal settings', () => {
    const nameField = () => document.querySelector<HTMLInputElement>('input[autocomplete="name"]')

    async function openSettings(user: User = USER) {
      const wrapper = mountSheet(user)
      await wrapper
        .findAll('button')
        .find((button) => button.text() === 'Personal Settings')!
        .trigger('click')
      return wrapper
    }

    async function saveAs(name: string) {
      const field = nameField()!
      field.value = name
      field.dispatchEvent(new Event('input'))
      field.form!.dispatchEvent(new Event('submit', { cancelable: true }))
      await flushPromises()
    }

    it('starts from the current name, saves the new one trimmed and closes', async () => {
      await openSettings()
      expect(nameField()!.value).toBe('Orata Kashi')

      await saveAs('  Orata K  ')

      expect(updateName).toHaveBeenCalledExactlyOnceWith('Orata K')
      expect(nameField()).toBeNull()
    })

    it('asks for a name, and sends nothing for the same one', async () => {
      await openSettings()

      await saveAs('   ')
      expect(document.body.textContent).toContain('Name is required')

      await saveAs('Orata Kashi')
      expect(nameField()).toBeNull()
      expect(updateName).not.toHaveBeenCalled()
    })

    it('stays open and says why when saving fails', async () => {
      updateName.mockRejectedValue(new AuthFailure({ kind: 'unreachable' }))
      await openSettings()

      await saveAs('Orata K')

      expect(document.body.textContent).toContain("couldn't reach Orata")
      expect(nameField()!.value).toBe('Orata K')
    })

    it('tells a family member that the family sees another name', async () => {
      await openSettings({ ...USER, family: { id: 'f1', role: 'Member' } })

      expect(document.body.textContent).toContain('Your name in the family does not change.')
    })

    const closeSettings = async () => {
      nameField()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()
      expect(nameField()).toBeNull()
    }
    const openAgain = (wrapper: VueWrapper) =>
      wrapper
        .findAll('button')
        .find((button) => button.text() === 'Personal Settings')!
        .trigger('click')

    it('does not start a second change from a sheet opened again while one is pending', async () => {
      let finish: () => void = () => {}
      updateName.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
      const wrapper = await openSettings()
      await saveAs('Orata K')
      await closeSettings()

      await openAgain(wrapper)
      expect(nameField()!.value).toBe('Orata K')
      await saveAs('Orata Kashi')
      expect(updateName).toHaveBeenCalledExactlyOnceWith('Orata K')
      expect(nameField()).not.toBeNull()

      finish()
      await flushPromises()
      updateName.mockResolvedValue(undefined)
      await saveAs('Kashi')
      expect(updateName).toHaveBeenLastCalledWith('Kashi')
      expect(nameField()).toBeNull()
    })

    it('says so when a change fails after its sheet was closed, until it has been seen', async () => {
      let fail: (error: Error) => void = () => {}
      updateName.mockReturnValue(new Promise<void>((_, reject) => (fail = reject)))
      const wrapper = await openSettings()
      await saveAs('Orata K')
      await closeSettings()

      fail(new AuthFailure({ kind: 'unreachable' }))
      await flushPromises()
      expect(wrapper.get('[role="alert"]').text()).toContain("couldn't reach Orata")

      await openAgain(wrapper)
      expect(nameField()!.value).toBe('Orata K')
      await closeSettings()
      expect(wrapper.text()).not.toContain("couldn't reach Orata")
    })

    it('keeps a pending change from another account', async () => {
      let finish: () => void = () => {}
      updateName.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)))
      const first = await openSettings()
      await saveAs('Orata K')
      first.unmount()

      await openSettings({ ...USER, id: 'u2', name: 'Budi' })
      expect(nameField()!.value).toBe('Budi')
      await saveAs('Budi S')
      expect(updateName).toHaveBeenLastCalledWith('Budi S')

      finish()
      await flushPromises()
    })
  })

  describe('require PIN', () => {
    const pinSwitch = (wrapper: VueWrapper) => wrapper.findAll('[role="switch"]')[1]!
    const sheet = () => document.querySelector<HTMLFormElement>('[role="dialog"] form')

    async function enter(digits: string) {
      const input = sheet()!.querySelector('input')!
      input.value = digits
      input.dispatchEvent(new Event('input'))
      await flushPromises()
      sheet()!.dispatchEvent(new Event('submit', { cancelable: true }))
      await flushPromises()
    }

    async function setPin() {
      requestCode.mockResolvedValue({ email: USER.email, uuid: 'code-1' })
      const wrapper = mountSheet()
      await pinSwitch(wrapper).trigger('click')
      expect(pinSwitch(wrapper).attributes('aria-checked')).toBe('false')
      await enter('123456')
      await enter('123456')
      await enter('654321')
      return wrapper
    }

    it('opens Set PIN and is on once that is done', async () => {
      // The real repository records it in the session.
      enable.mockImplementation(async () => {
        useSessionStore().setPinEnabled(USER.id, true)
        return 'enabled'
      })

      const wrapper = await setPin()

      expect(sheet()).toBeNull()
      expect(pinSwitch(wrapper).attributes('aria-checked')).toBe('true')
      expect(wrapper.text()).not.toContain('A PIN was already on')
    })

    it('says so when a PIN was on already', async () => {
      enable.mockResolvedValue('alreadyEnabled')

      const wrapper = await setPin()

      expect(wrapper.text()).toContain('A PIN was already on')
    })

    it('opens Turn off PIN while the PIN is on, and is off once that is done', async () => {
      requestCode.mockResolvedValue({ email: USER.email, uuid: 'code-1' })
      // The real repository records it in the session.
      disable.mockImplementation(async () => useSessionStore().setPinEnabled(USER.id, false))
      const wrapper = mountSheet({ ...USER, isPinEnabled: true })

      await pinSwitch(wrapper).trigger('click')
      expect(document.body.textContent).toContain('Turn off PIN')
      expect(pinSwitch(wrapper).attributes('aria-checked')).toBe('true')
      await enter('123456')
      await enter('654321')

      expect(disable).toHaveBeenCalledOnce()
      expect(sheet()).toBeNull()
      expect(pinSwitch(wrapper).attributes('aria-checked')).toBe('false')
    })
  })

  describe('date settings', () => {
    const days = () => [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    const picked = () =>
      days()
        .find((day) => day.getAttribute('aria-checked') === 'true')
        ?.textContent?.trim()

    async function openDates() {
      const wrapper = mountSheet()
      await wrapper
        .findAll('button')
        .find((button) => button.text() === 'Date Settings')!
        .trigger('click')
      await flushPromises()
      return wrapper
    }

    async function save() {
      document
        .querySelector('[role="radiogroup"]')!
        .closest('form')!
        .dispatchEvent(new Event('submit', { cancelable: true }))
      await flushPromises()
    }

    it('starts from the saved day, saves the picked one and closes', async () => {
      await openDates()
      expect(days()).toHaveLength(31)
      expect(picked()).toBe('25')

      days()[27]!.click()
      await save()

      expect(updateIncomeDay).toHaveBeenCalledExactlyOnceWith(28)
      expect(days()).toHaveLength(0)
    })

    it('sends nothing for the same day', async () => {
      await openDates()

      await save()

      expect(updateIncomeDay).not.toHaveBeenCalled()
      expect(days()).toHaveLength(0)
    })

    it('offers the 1st while none is saved, and records it on save', async () => {
      readIncomeDay.mockResolvedValue({ state: 'unset' })
      await openDates()
      expect(picked()).toBe('1')

      await save()

      expect(updateIncomeDay).toHaveBeenCalledExactlyOnceWith(1)
    })

    it('saves nothing before the date is read, and can try again', async () => {
      readIncomeDay.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
      await openDates()
      expect(document.body.textContent).toContain("couldn't reach Orata")
      expect(days()[0]!.disabled).toBe(true)
      await save()
      expect(updateIncomeDay).not.toHaveBeenCalled()

      ;[...document.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === 'Retry')!
        .click()
      await flushPromises()

      expect(picked()).toBe('25')
    })

    it('follows a save that finishes after the sheet was opened again', async () => {
      let finish: () => void = () => {}
      updateIncomeDay.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)))
      const wrapper = await openDates()
      days()[9]!.click()
      await save()
      days()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()
      // The server still has the 25th while the save runs.
      await wrapper
        .findAll('button')
        .find((button) => button.text() === 'Date Settings')!
        .trigger('click')
      await flushPromises()
      finish()
      await flushPromises()

      days()[24]!.click()
      await save()

      expect(updateIncomeDay).toHaveBeenLastCalledWith(25)
      expect(updateIncomeDay).toHaveBeenCalledTimes(2)
    })

    it('stays open with the pick and says why when saving fails', async () => {
      updateIncomeDay.mockRejectedValue(new AuthFailure({ kind: 'unreachable' }))
      await openDates()

      days()[9]!.click()
      await save()

      expect(document.body.textContent).toContain("couldn't reach Orata")
      expect(picked()).toBe('10')
    })
  })

  describe('change photo', () => {
    async function pick(wrapper: VueWrapper, file: File) {
      const input = wrapper.get<HTMLInputElement>('[data-testid="photo-input"]')
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')
      await flushPromises()
    }
    const jpeg = () => new File(['x'], 'me.jpg', { type: 'image/jpeg' })
    const saveButton = () =>
      [...document.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Save',
      )

    it('has a camera button that opens the file picker for JPEG, PNG and GIF', () => {
      const wrapper = mountSheet()
      const input = wrapper.get<HTMLInputElement>('[data-testid="photo-input"]')
      const click = vi.spyOn(input.element, 'click')

      wrapper.get<HTMLButtonElement>('button[aria-label="Change photo"]').element.click()

      expect(click).toHaveBeenCalled()
      expect(input.attributes('accept')).toBe('image/jpeg,image/png,image/gif')
    })

    it('refuses a file that is not a JPEG, PNG or GIF', async () => {
      const wrapper = mountSheet()

      await pick(wrapper, new File(['<svg/>'], 'me.svg', { type: 'image/svg+xml' }))

      expect(wrapper.get('[role="alert"]').text()).toContain('JPEG, PNG or GIF')
      expect(decodePhoto).not.toHaveBeenCalled()
    })

    it('says so when the file cannot be read as a picture', async () => {
      decodePhoto.mockRejectedValue(new Error('bad'))
      const wrapper = mountSheet()

      await pick(wrapper, jpeg())

      expect(wrapper.get('[role="alert"]').text()).toContain("couldn't be read")
    })

    it('crops, uploads and closes the crop sheet', async () => {
      const wrapper = mountSheet()

      await pick(wrapper, jpeg())
      saveButton()!.click()
      await flushPromises()

      expect(updateAvatar).toHaveBeenCalledOnce()
      expect(updateAvatar.mock.calls[0]![0]).toBeInstanceOf(Blob)
      expect(saveButton()).toBeUndefined()
    })

    it('keeps the crop sheet open and tells why when the upload fails', async () => {
      updateAvatar.mockRejectedValue(new AuthFailure({ kind: 'invalidPhoto' }))
      const wrapper = mountSheet()

      await pick(wrapper, jpeg())
      saveButton()!.click()
      await flushPromises()

      expect(document.body.textContent).toContain("That photo couldn't be used")
      expect(saveButton()).toBeDefined()
    })

    it('shows the photo once the session has one', async () => {
      const wrapper = mountSheet()

      useSessionStore().setAvatar('u1', 'https://files/me.jpg')
      await flushPromises()

      expect(wrapper.get('img').attributes('src')).toBe('https://files/me.jpg')
    })
  })
})
