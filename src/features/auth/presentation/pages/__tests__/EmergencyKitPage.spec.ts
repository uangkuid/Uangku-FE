import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { registrationSecrets } from '../../registrationSecrets'
import { useRegistrationStore } from '../../stores/registration'
import EmergencyKitPage from '../EmergencyKitPage.vue'

const KEY = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'

const guard = vi.hoisted(() => ({ leave: null as null | (() => Promise<boolean>) }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ resolve: () => ({ href: '/login' }) }),
  onBeforeRouteLeave: (leave: () => Promise<boolean>) => (guard.leave = leave),
}))

const useCases = vi.hoisted(() => ({
  finish: vi.fn<(input: unknown) => Promise<void>>(async () => {}),
  discard: vi.fn<() => void>(),
}))
const passkeyOfferUseCases = vi.hoisted(() => ({ isDue: vi.fn<() => boolean>(() => false) }))
vi.mock('@/features/auth/di', () => ({ passkeyOfferUseCases, registrationUseCases: useCases }))

const files = vi.hoisted(() => ({
  downloadFile: vi.fn<(blob: Blob, name: string) => void>(),
  openFile: vi.fn<(blob: Blob) => boolean>(() => true),
}))
vi.mock('@/core/platform/files', () => files)

const writer = vi.hoisted(() => vi.fn<(...args: unknown[]) => Blob>(() => new Blob(['pdf'])))
const load = vi.hoisted(() => vi.fn<() => Promise<typeof writer>>())
vi.mock('@/features/auth/presentation/emergencyKitPdf', () => ({
  EMERGENCY_KIT_FILE: 'Orata-Emergency-Kit.pdf',
  loadEmergencyKitWriter: load,
}))

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  load.mockResolvedValue(writer)
  const registration = useRegistrationStore()
  registration.start({ name: 'Budi', email: 'budi@uangku.id', password: 'a-password' })
  registration.keysReady(KEY)
  registration.created()
})

afterEach(() => {
  vi.clearAllMocks()
})

async function open() {
  const wrapper = mount(EmergencyKitPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
  await flushPromises()
  return wrapper
}

type Page = Awaited<ReturnType<typeof open>>

async function click(wrapper: Page, selector: string) {
  await wrapper.get(selector).trigger('click')
  await flushPromises()
}

const save = async (wrapper: Page) => {
  await wrapper
    .findAll('button')
    .find((button) => button.text() === 'Save Secret Key')!
    .trigger('click')
  await flushPromises()
}

describe('EmergencyKitPage', () => {
  it('does not remember the key in offline mode unless the user ticks it', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    const wrapper = await open()
    localStorage.clear()

    expect(wrapper.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(false)
    await save(wrapper)
    await guard.leave!()

    expect(useCases.finish).toHaveBeenCalledWith(expect.objectContaining({ remember: false }))
  })

  it.each([
    [false, 'home'],
    [true, 'passkey-offer'],
  ])('with a passkey to offer: %s, goes on to %s', async (due, name) => {
    passkeyOfferUseCases.isDue.mockReturnValueOnce(due)
    const wrapper = await open()
    await save(wrapper)

    expect(wrapper.getComponent(RouterLinkStub).props('to')).toMatchObject({ name })
  })

  it('holds the user until the kit is saved', async () => {
    const wrapper = await open()
    expect(wrapper.findComponent(RouterLinkStub).exists()).toBe(false)

    await expect(guard.leave!()).resolves.toBe(false)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('before you leave')
    expect(useCases.finish).not.toHaveBeenCalled()
  })

  it('downloads a PDF with the new key, then lets the user continue', async () => {
    const wrapper = await open()

    await save(wrapper)

    expect(writer).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Budi',
        email: 'budi@uangku.id',
        secretKey: KEY,
        signInUrl: `${window.location.origin}/login`,
      }),
      { autoPrint: false },
    )
    expect(files.downloadFile).toHaveBeenCalledWith(expect.any(Blob), 'Orata-Emergency-Kit.pdf')
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'home' })
  })

  it('remembers the key by default, and forgets the sign-up on leaving', async () => {
    const wrapper = await open()
    await save(wrapper)

    await expect(guard.leave!()).resolves.toBe(true)

    expect(useCases.finish).toHaveBeenCalledWith({
      email: 'budi@uangku.id',
      secretKey: KEY,
      remember: true,
    })
    expect(useRegistrationStore().stage).toBe('form')
    expect(registrationSecrets.secretKey).toBe('')
  })

  it('does not remember the key once the box is unticked', async () => {
    const wrapper = await open()
    await wrapper.get('input[type="checkbox"]').setValue(false)
    await save(wrapper)

    await guard.leave!()

    expect(useCases.finish).toHaveBeenCalledWith(expect.objectContaining({ remember: false }))
  })

  it('prints in a new tab, or downloads when the tab is blocked', async () => {
    const wrapper = await open()

    await click(wrapper, '[aria-label="Print Emergency Kit"]')
    expect(writer).toHaveBeenLastCalledWith(expect.anything(), { autoPrint: true })
    expect(files.openFile).toHaveBeenCalled()
    expect(files.downloadFile).not.toHaveBeenCalled()

    files.openFile.mockReturnValueOnce(false)
    await click(wrapper, '[aria-label="Print Emergency Kit"]')
    expect(files.downloadFile).toHaveBeenCalled()
  })

  it('says so when the PDF cannot be made, and keeps holding', async () => {
    load.mockRejectedValue(new Error('chunk failed'))
    const wrapper = await open()

    await save(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain("Couldn't make your Emergency Kit")
    await expect(guard.leave!()).resolves.toBe(false)
  })
})
