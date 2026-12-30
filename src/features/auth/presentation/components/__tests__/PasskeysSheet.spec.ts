import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useSessionStore } from '@/core/session/sessionStore'
import type { PasskeyCreation } from '@/features/auth/domain/ManagePasskeyRepository'
import { AuthFailure, type AuthError } from '@/features/auth/domain/model/AuthError'
import type { Passkey, PasskeyList } from '@/features/auth/domain/model/Passkey'
import type { PinCode } from '@/features/auth/domain/model/Pin'
import type { PasskeyPrompt } from '@/features/auth/domain/PasskeyRepository'
import PasskeysSheet from '../PasskeysSheet.vue'

const { secretKey, isSupported, manage } = vi.hoisted(() => ({
  secretKey: vi.fn<() => string | null>(),
  isSupported: vi.fn<() => boolean>(),
  manage: {
    list: vi.fn<() => Promise<PasskeyList>>(),
    rename: vi.fn<(id: string, name: string) => Promise<Passkey>>(),
    prove: vi.fn<(password: string, secretKey: string | null) => Promise<string>>(),
    requestAddCode: vi.fn<(proof: string) => Promise<PinCode>>(),
    start: vi.fn<(code: string, uuid: string) => Promise<string>>(),
    prepare: vi.fn<(grant: string) => Promise<void>>(),
    create: vi.fn<(grant: string, prompt: PasskeyPrompt) => Promise<PasskeyCreation>>(),
    requestRemoveCode: vi.fn<(id: string) => Promise<PinCode>>(),
    remove: vi.fn<(id: string, code: string, uuid: string) => Promise<void>>(),
  },
}))
vi.mock('@/features/auth/di', () => ({
  authUseCases: { secretKey },
  passkeyUseCases: { isSupported },
  managePasskeyUseCases: manage,
}))

const HELLO: Passkey = {
  id: 'p1',
  name: 'Windows Hello',
  addedAt: new Date(2026, 11, 2).getTime(),
  lastUsedAt: null,
}
const PHONE: Passkey = { ...HELLO, id: 'p2', name: 'My phone' }
const failure = (error: AuthError) => new AuthFailure(error)
const CODE = { email: 'budi@uangku.id', uuid: 'code-1' }

let passkeys: Passkey[]

enableAutoUnmount(afterEach)
beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().unlock({
    id: 'u1',
    name: 'Budi',
    email: 'budi@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
  passkeys = [HELLO, PHONE]
  secretKey.mockReset().mockReturnValue('ORATA-KEY')
  isSupported.mockReset().mockReturnValue(true)
  manage.list.mockReset().mockImplementation(async () => ({ passkeys, max: 10 }))
  manage.rename.mockReset().mockImplementation(async (id, name) => ({ ...HELLO, id, name }))
  manage.prove.mockReset().mockResolvedValue('proof')
  manage.requestAddCode.mockReset().mockResolvedValue(CODE)
  manage.start.mockReset().mockResolvedValue('grant')
  manage.prepare.mockReset().mockResolvedValue()
  manage.create.mockReset().mockResolvedValue({ kind: 'added', passkey: HELLO })
  manage.requestRemoveCode.mockReset().mockResolvedValue(CODE)
  manage.remove.mockReset().mockResolvedValue()
})
afterEach(() => {
  document.body.innerHTML = ''
})

// The stacked sheets are teleported, so everything is looked up in the document.
const text = () => document.body.textContent!.replace(/\s+/g, ' ')
const button = (name: string) =>
  [...document.querySelectorAll('button')].filter(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent!.trim()) === name,
  )
async function press(name: string) {
  button(name).pop()!.click()
  await flushPromises()
}
async function fill(selector: string, value: string) {
  const field = document.querySelector<HTMLInputElement>(selector)!
  field.value = value
  field.dispatchEvent(new Event('input'))
  await flushPromises()
}
const fillCode = (code = '123456') => fill('input[inputmode="numeric"]', code)
const alerts = () =>
  [...document.querySelectorAll('[role="alert"]')].map((it) => it.textContent!.trim())

async function open() {
  const wrapper = mount(PasskeysSheet, { attachTo: document.body })
  await flushPromises()
  return wrapper
}
async function openAdd() {
  const wrapper = await open()
  await press('Add passkey')
  return wrapper
}
async function toCode() {
  const wrapper = await openAdd()
  await fill('#current-password', 'password')
  await press('Continue')
  return wrapper
}
async function toDialog() {
  const wrapper = await toCode()
  await fillCode()
  await press('Continue')
  return wrapper
}
async function toRemoval() {
  const wrapper = await open()
  await press('Edit Windows Hello')
  await press('Remove passkey')
  await press('Continue')
  return wrapper
}

describe('the list', () => {
  it('shows each passkey with when it was added and used', async () => {
    await open()
    expect(text()).toContain('Windows Hello')
    expect(text()).toContain('Added 2 Dec 2026 · Not used yet')
  })

  it('offers another try when it cannot be read', async () => {
    manage.list.mockRejectedValueOnce(failure({ kind: 'unreachable' }))
    await open()
    expect(text()).toContain("Couldn't load your passkeys")
    expect(button('Add passkey')[0]!.disabled).toBe(true)

    await press('Try again')
    expect(text()).toContain('Windows Hello')
  })

  it('has nothing to add at the limit or in a browser without passkeys', async () => {
    manage.list.mockResolvedValue({ passkeys, max: 2 })
    const wrapper = await open()
    expect(text()).toContain('You have 2 passkeys, the most you can have.')
    expect(button('Add passkey')[0]!.disabled).toBe(true)
    wrapper.unmount()

    isSupported.mockReturnValue(false)
    await open()
    expect(text()).toContain('You can still remove the ones you have.')
    expect(button('Add passkey')[0]!.disabled).toBe(true)
  })
})

describe('adding one', () => {
  it('goes from the password to the code, the dialog and a name', async () => {
    passkeys = []
    await toCode()
    expect(manage.prove).toHaveBeenCalledExactlyOnceWith('password', null)
    expect(text()).toContain("We've sent a 6-digit code to budi@uangku.id.")

    let answer!: (made: PasskeyCreation) => void
    manage.create.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await fillCode()
    await press('Continue')
    expect(manage.start).toHaveBeenCalledExactlyOnceWith('123456', 'code-1')
    expect(text()).toContain('Waiting for your device…')

    passkeys = [HELLO]
    answer({ kind: 'added', passkey: HELLO })
    await flushPromises()
    expect(text()).toContain('Passkey added.')
    const name = [...document.querySelectorAll('input')].pop()!
    expect(name.value).toBe('Windows Hello')
    name.value = ' Laptop '
    name.dispatchEvent(new Event('input'))
    await press('Done')

    expect(manage.rename).toHaveBeenCalledExactlyOnceWith('p1', 'Laptop')
    expect(manage.list).toHaveBeenCalledTimes(2)
  })

  it('says that the password is wrong', async () => {
    manage.requestAddCode.mockRejectedValueOnce(failure({ kind: 'wrongPassword' }))
    await toCode()
    expect(text()).toContain('Step 1 of 3')
    expect(alerts()).toEqual(['Password is incorrect.'])
  })

  it('does not refuse a password typed since', async () => {
    let refuse!: (error: AuthFailure) => void
    manage.requestAddCode.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
    await toCode()
    await fill('#current-password', 'the right one')
    refuse(failure({ kind: 'wrongPassword' }))
    await flushPromises()
    expect(alerts()).toEqual([])
    expect(button('Continue')[0]!.disabled).toBe(false)
  })

  it('keeps the added passkey when a read from before it answers late', async () => {
    const wrapper = await openAdd()
    let answer!: (list: PasskeyList) => void
    manage.list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await press('Cancel')
    manage.create.mockResolvedValueOnce({
      kind: 'added',
      passkey: { ...HELLO, id: 'p3', name: 'New one' },
    })
    await press('Add passkey')
    await fill('#current-password', 'password')
    await press('Continue')
    await fillCode()
    await press('Continue')
    answer({ passkeys: [HELLO, PHONE], max: 10 })
    await flushPromises()
    expect(wrapper.html()).toContain('New one')
  })

  it('asks for the Secret Key after a sign-in with a passkey', async () => {
    secretKey.mockReturnValue(null)
    await toCode()
    expect(manage.prove).not.toHaveBeenCalled()

    const key = `ORATA-${'A'.repeat(6)}`
    await fill('input[placeholder="Enter your Secret Key"]', key)
    await press('Continue')
    // Not one that could be a key, so nothing was sent.
    expect(manage.prove).not.toHaveBeenCalled()
    expect(alerts()).toHaveLength(1)
  })

  it('says that the code could not be sent', async () => {
    manage.requestAddCode.mockRejectedValueOnce(failure({ kind: 'unreachable' }))
    await toCode()
    expect(alerts()[0]).toContain("We couldn't send the code.")
  })

  it.each([
    ['wrongCode', "That code isn't right.", false],
    ['codeExpired', 'That code has expired.', true],
    ['codeBurned', 'Too many wrong codes.', true],
  ] as const)('shows %s at the code', async (kind, message, needsNew) => {
    manage.start.mockRejectedValueOnce(failure({ kind }))
    await toDialog()
    expect(text()).toContain(message)
    expect(button('Continue').pop()!.disabled).toBe(needsNew)

    await press('Resend code')
    expect(manage.requestAddCode).toHaveBeenLastCalledWith('proof')
    expect(text()).not.toContain(message)
  })

  it('tries again without another code when the dialog was closed', async () => {
    manage.create.mockRejectedValueOnce(failure({ kind: 'passkeyFailed' }))
    await toDialog()
    expect(alerts()[0]).toContain("The passkey wasn't added.")
    expect(manage.prepare).toHaveBeenCalledExactlyOnceWith('grant')

    await press('Try again')
    expect(manage.start).toHaveBeenCalledOnce()
    expect(text()).toContain('Passkey added.')
  })

  it('needs a new code once the time for trying again is over', async () => {
    manage.create.mockRejectedValueOnce(failure({ kind: 'codeExpired' }))
    await toDialog()
    expect(text()).toContain('Step 2 of 3')
    expect(text()).toContain('That code has expired.')
  })

  it('has no other try where there is a passkey already', async () => {
    manage.create.mockRejectedValueOnce(failure({ kind: 'passkeyExists' }))
    await toDialog()
    expect(text()).toContain("You don't need another one here.")
    expect(button('Try again')).toHaveLength(0)
  })

  it('says when it may have been saved all the same', async () => {
    manage.create.mockRejectedValueOnce(failure({ kind: 'passkeyNotSaved', unsure: true }))
    await toDialog()
    expect(text()).toContain('It may have been saved all the same.')
    expect(text()).not.toContain('Nothing changed on your account.')
  })

  it('uses the passkey once where that is needed, and can repeat it', async () => {
    const finish = vi
      .fn<(prompt?: PasskeyPrompt) => Promise<Passkey>>()
      .mockRejectedValueOnce(failure({ kind: 'passkeyFailed' }))
      .mockResolvedValueOnce(HELLO)
    const discard = vi.fn<() => void>()
    manage.create.mockResolvedValueOnce({ kind: 'useNeeded', finish, discard })
    await toDialog()
    expect(text()).toContain('One more step')

    await press('Use passkey')
    expect(text()).toContain('One more step')
    await press('Use passkey')

    expect(text()).toContain('Passkey added.')
    expect(discard).not.toHaveBeenCalled()
  })

  it.each([
    [false, 1],
    [true, 0],
  ])('drops a passkey that was used (%s) and not saved %i times', async (used, times) => {
    const discard = vi.fn<() => void>()
    const finish = async (prompt?: PasskeyPrompt): Promise<Passkey> => {
      if (used) prompt!.onUsed!()
      throw failure(used ? { kind: 'passkeyNotSaved', unsure: true } : { kind: 'passkeyFailed' })
    }
    manage.create.mockResolvedValueOnce({ kind: 'useNeeded', finish, discard })
    const wrapper = await toDialog()
    await press('Use passkey')

    wrapper.unmount()
    expect(discard).toHaveBeenCalledTimes(times)
  })

  it('ends the dialog when it is cancelled, but stays while the passkey is saved', async () => {
    let prompt!: PasskeyPrompt
    manage.create.mockImplementation((_, given) => {
      prompt = given
      return new Promise(() => {})
    })
    const wrapper = await toDialog()
    prompt.onUsed!()
    await flushPromises()
    expect(text()).toContain('Saving your passkey…')
    expect(button('Cancel').pop()!.disabled).toBe(true)
    expect(prompt.signal!.aborted).toBe(false)

    wrapper.unmount()
    expect(prompt.signal!.aborted).toBe(true)
  })
})

describe('editing one', () => {
  it('needs a name', async () => {
    await open()
    await press('Edit Windows Hello')
    const field = 'form input'
    await fill(field, '  ')
    expect(text()).toContain('Enter a name for this passkey.')
    expect(button('Save')[0]!.disabled).toBe(true)

    await fill(field, 'x'.repeat(41))
    expect(text()).toContain('Use 40 characters or fewer.')
    await fill(field, 'Laptop')
    await press('Save')
    expect(manage.rename).toHaveBeenCalledExactlyOnceWith('p1', 'Laptop')
  })

  it('stays on Back while the name is being saved', async () => {
    let refuse!: (error: AuthFailure) => void
    manage.rename.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
    await open()
    await press('Edit Windows Hello')
    await fill('form input', 'Laptop')
    await press('Save')

    useOverlayStore().closeTop()
    refuse(failure({ kind: 'unreachable' }))
    await flushPromises()
    expect(text()).toContain('Edit passkey')
    expect(alerts()).toHaveLength(1)

    useOverlayStore().closeTop()
    await flushPromises()
    expect(text()).not.toContain('Edit passkey')
  })

  it('takes one removed elsewhere away when the code is sent again', async () => {
    await toRemoval()
    manage.requestRemoveCode.mockRejectedValueOnce(failure({ kind: 'passkeyUnknown' }))
    passkeys = [PHONE]
    await press('Resend code')
    expect(button('Edit Windows Hello')).toHaveLength(0)
    expect(text()).not.toContain('Enter it to remove')
  })

  it('says what removing the last one means', async () => {
    passkeys = [HELLO]
    await open()
    await press('Edit Windows Hello')
    await press('Remove passkey')
    expect(text()).toContain('Remove your only passkey?')
    expect(manage.requestRemoveCode).not.toHaveBeenCalled()
  })

  it('removes it with the emailed code', async () => {
    await toRemoval()
    expect(manage.requestRemoveCode).toHaveBeenCalledExactlyOnceWith('p1')
    expect(text()).toContain('Enter it to remove Windows Hello.')

    passkeys = [PHONE]
    await fillCode()
    await press('Remove passkey')

    expect(manage.remove).toHaveBeenCalledExactlyOnceWith('p1', '123456', 'code-1')
    expect(text()).toContain('Passkey removed.')
    expect(button('Edit Windows Hello')).toHaveLength(0)
  })

  it('keeps the code when the removal failed', async () => {
    manage.remove.mockRejectedValueOnce(failure({ kind: 'unreachable' }))
    await toRemoval()
    await fillCode()
    await press('Remove passkey')
    expect(alerts()[0]).toContain("Couldn't remove the passkey.")

    await press('Try again')
    expect(manage.remove).toHaveBeenCalledTimes(2)
    expect(manage.requestRemoveCode).toHaveBeenCalledOnce()
  })

  it('can ask again for a code that was not sent', async () => {
    manage.requestRemoveCode.mockRejectedValueOnce(failure({ kind: 'unreachable' }))
    await toRemoval()
    expect(text()).toContain('Windows Hello is still on your account.')

    await press('Try again')
    expect(text()).toContain('Enter it to remove Windows Hello.')
  })
})
