import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import type { PasskeyCreation } from '../../../domain/ManagePasskeyRepository'
import { type AuthError, AuthFailure } from '../../../domain/model/AuthError'
import type { PasskeyPrompt } from '../../../domain/PasskeyRepository'
import PasskeyOfferPage from '../PasskeyOfferPage.vue'

const router = vi.hoisted(() => ({
  query: {} as Record<string, string>,
  leave: null as null | (() => boolean),
}))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => ({ query: router.query }),
  onBeforeRouteLeave: (leave: () => boolean) => (router.leave = leave),
}))

const { offer, manage } = vi.hoisted(() => ({
  offer: {
    requestCode: vi.fn<() => Promise<{ email: string; uuid: string }>>(),
  },
  manage: {
    start: vi.fn<(code: string, uuid: string) => Promise<string>>(),
    prepare: vi.fn<(grant: string) => Promise<void>>(async () => {}),
    create: vi.fn<(grant: string, prompt: PasskeyPrompt) => Promise<PasskeyCreation>>(),
  },
}))
vi.mock('@/features/auth/di', () => ({
  passkeyOfferUseCases: offer,
  managePasskeyUseCases: manage,
}))

const PASSKEY = { id: 'p1', name: 'Windows Hello', addedAt: 0, lastUsedAt: null }
const ADDED: PasskeyCreation = { kind: 'added', passkey: PASSKEY }
const failure = (error: AuthError) => new AuthFailure(error)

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
  vi.resetAllMocks()
  manage.prepare.mockResolvedValue()
  manage.start.mockResolvedValue('grant')
  offer.requestCode.mockResolvedValue({ email: 'budi@uangku.id', uuid: 'code' })
  router.query = {}
})

const open = () => mount(PasskeyOfferPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
type Page = ReturnType<typeof open>

const title = (page: Page) => page.get('h1').text()
const link = (page: Page, name: string) =>
  page.findAllComponents(RouterLinkStub).find((found) => found.text() === name)
const button = (page: Page, name: string) =>
  page.findAll('button').find((found) => found.text() === name)

async function press(page: Page, name: string) {
  await button(page, name)!.trigger('click')
  await flushPromises()
}

async function enterCode(page: Page) {
  await page.get('input').setValue('482901')
  await page.get('form').trigger('submit')
  await flushPromises()
}

async function toDialog() {
  const page = open()
  await press(page, 'Add passkey')
  await enterCode(page)
  return page
}

describe('PasskeyOfferPage', () => {
  it('adds a passkey with the emailed code, without the password', async () => {
    manage.create.mockResolvedValue(ADDED)
    const page = open()
    expect(page.find('input').exists()).toBe(false)

    await press(page, 'Add passkey')
    expect(title(page)).toBe('Check your email')
    expect(page.text()).toContain('budi@uangku.id')

    await enterCode(page)
    expect(manage.start).toHaveBeenCalledWith('482901', 'code')
    expect(title(page)).toBe('Passkey added')
    expect(link(page, 'Go to Home')!.props('to')).toEqual({ name: 'home' })
  })

  it('leads on to where the user was going', () => {
    router.query = { redirect: '/wallets' }
    expect(link(open(), 'Not now')!.props('to')).toBe('/wallets')
  })

  it('stays on the offer when the code cannot be sent', async () => {
    offer.requestCode.mockRejectedValueOnce(failure({ kind: 'unreachable' }))
    const page = open()
    await press(page, 'Add passkey')
    expect(title(page)).toBe('Add a passkey')
    expect(page.get('[role="alert"]').text()).toContain("We couldn't send the code")

    await press(page, 'Add passkey')
    expect(title(page)).toBe('Check your email')
  })

  it('does not send another code after Cancel while the first one stands', async () => {
    const page = open()
    await press(page, 'Add passkey')
    await press(page, 'Cancel')
    expect(title(page)).toBe('Add a passkey')

    await press(page, 'Add passkey')
    expect(title(page)).toBe('Check your email')
    expect(offer.requestCode).toHaveBeenCalledOnce()
  })

  it('takes a wrong code back to the code', async () => {
    manage.start.mockRejectedValueOnce(failure({ kind: 'wrongCode' }))
    const page = await toDialog()
    expect(title(page)).toBe('Check your email')
    expect(page.text()).toContain("That code isn't right")
    expect(manage.create).not.toHaveBeenCalled()
  })

  it('closes the dialog on Cancel, and tries again without another code', async () => {
    let signal: AbortSignal | undefined
    manage.create.mockImplementationOnce((_, prompt) => {
      signal = prompt.signal
      return new Promise((_resolve, reject) =>
        signal!.addEventListener('abort', () => reject(failure({ kind: 'passkeyFailed' }))),
      )
    })
    const page = await toDialog()
    expect(page.text()).toContain('Waiting for your device…')

    await press(page, 'Cancel')
    expect(signal!.aborted).toBe(true)
    expect(title(page)).toBe("The passkey wasn't added")
    expect(manage.prepare).toHaveBeenCalledWith('grant')

    manage.create.mockResolvedValueOnce(ADDED)
    await press(page, 'Try again')
    expect(title(page)).toBe('Passkey added')
    expect(offer.requestCode).toHaveBeenCalledOnce()
  })

  it('has a passkey used once where that is needed, and drops it on Cancel', async () => {
    const discard = vi.fn<() => void>()
    const finish = vi.fn<() => Promise<typeof PASSKEY>>()
    finish.mockRejectedValueOnce(failure({ kind: 'passkeyFailed' }))
    manage.create.mockResolvedValue({ kind: 'useNeeded', finish, discard })
    const page = await toDialog()
    expect(title(page)).toBe('One more step')

    await press(page, 'Use passkey')
    expect(title(page)).toBe('One more step')
    expect(page.find('[role="alert"]').exists()).toBe(true)

    await press(page, 'Cancel')
    expect(title(page)).toBe("The passkey wasn't added")
    expect(discard).toHaveBeenCalledOnce()
  })

  it.each<[AuthError, string, boolean]>([
    [{ kind: 'passkeyCannotUnlock' }, "This passkey can't open your data", true],
    [{ kind: 'passkeyExists' }, 'You already have a passkey here', false],
    [{ kind: 'passkeyNotSaved', unsure: true }, "We're not sure your passkey was added", true],
    [{ kind: 'unreachable' }, "The passkey wasn't added", true],
  ])('says why none was added: %o', async (error, expected, retry) => {
    manage.create.mockRejectedValue(failure(error))
    const page = await toDialog()
    expect(title(page)).toBe(expected)
    expect(button(page, 'Try again') !== undefined).toBe(retry)
    expect(link(page, retry ? 'Not now' : 'Go to Home')).toBeDefined()
  })

  it('asks for a new code once trying again is no longer allowed', async () => {
    manage.create.mockRejectedValueOnce(failure({ kind: 'codeExpired' }))
    const page = await toDialog()
    expect(title(page)).toBe('Check your email')
    expect(page.text()).toContain('That code has expired. Send a new one.')

    await press(page, 'Resend code')
    expect(offer.requestCode).toHaveBeenCalledTimes(2)
  })

  it('cannot be left while the passkey is being saved', async () => {
    let save!: (made: PasskeyCreation) => void
    manage.create.mockImplementationOnce((_, prompt) => {
      prompt.onUsed!()
      return new Promise((resolve) => (save = resolve))
    })
    const page = await toDialog()
    expect(page.text()).toContain('Saving your passkey…')
    expect(router.leave!()).toBe(false)
    // Unless the session ends: the login takes over.
    useSessionStore().clear()
    expect(router.leave!()).toBe(true)

    save(ADDED)
    await flushPromises()
  })

  it('stays until the save is over, also when a cancelled attempt ends meanwhile', async () => {
    let endCancelled!: (error: unknown) => void
    let save!: (made: PasskeyCreation) => void
    manage.create.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (endCancelled = reject)),
    )
    manage.create.mockImplementationOnce((_, prompt) => {
      prompt.onUsed!()
      return new Promise((resolve) => (save = resolve))
    })
    const page = await toDialog()
    await press(page, 'Cancel')
    await press(page, 'Try again')
    endCancelled(failure({ kind: 'passkeyFailed' }))
    await flushPromises()
    expect(page.text()).toContain('Saving your passkey…')
    expect(router.leave!()).toBe(false)

    save(ADDED)
    await flushPromises()
    expect(title(page)).toBe('Passkey added')
    expect(router.leave!()).toBe(true)
  })
})
