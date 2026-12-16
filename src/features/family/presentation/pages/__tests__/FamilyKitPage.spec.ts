import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { familySecrets } from '../../familySecrets'
import FamilyKitPage from '../FamilyKitPage.vue'

const KEY = 'UANGKU-F3WN-P8LC-J6Y-2DA'

const guard = vi.hoisted(() => ({ leave: null as null | (() => boolean) }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  onBeforeRouteLeave: (leave: () => boolean) => (guard.leave = leave),
}))

const files = vi.hoisted(() => ({
  downloadFile: vi.fn<(blob: Blob, name: string) => void>(),
  openFile: vi.fn<(blob: Blob) => boolean>(() => true),
}))
vi.mock('@/core/platform/files', () => files)

const writer = vi.hoisted(() => vi.fn<(...args: unknown[]) => Blob>(() => new Blob(['pdf'])))
const load = vi.hoisted(() => vi.fn<() => Promise<typeof writer>>())
vi.mock('@/features/family/presentation/familyKitPdf', () => ({
  FAMILY_KIT_FILE: 'Uangku-Family-Emergency-Kit.pdf',
  loadFamilyKitWriter: load,
}))

enableAutoUnmount(afterEach)

let pinia: Pinia

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: { id: 'f1', role: 'Owner' },
  })
  load.mockResolvedValue(writer)
  familySecrets.secretKey = KEY
  familySecrets.familyName = 'Oratakashi Family'
})

afterEach(() => {
  vi.clearAllMocks()
  familySecrets.clear()
})

async function open() {
  const wrapper = mount(FamilyKitPage, {
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  return wrapper
}

type Page = Awaited<ReturnType<typeof open>>

const goOn = (wrapper: Page) =>
  wrapper.findAllComponents(RouterLinkStub).find((link) => link.text().includes('Go to Family'))

const press = async (wrapper: Page, name: string) => {
  await wrapper
    .findAll('button')
    .find((button) => button.text() === name || button.attributes('aria-label') === name)!
    .trigger('click')
  await flushPromises()
}

describe('FamilyKitPage', () => {
  it('shows the family and the key that was made on this device', async () => {
    const wrapper = await open()

    expect((wrapper.get('input[readonly]').element as HTMLInputElement).value).toBe(
      'Oratakashi Family',
    )
    await press(wrapper, 'Show Family Secret Key')
    expect(
      wrapper
        .findAll('input')
        .map((input) => input.element.value)
        .includes(KEY),
    ).toBe(true)
  })

  it('saves the kit as a file, but goes on only once the user says it is stored', async () => {
    const wrapper = await open()
    expect(goOn(wrapper)).toBeUndefined()

    await press(wrapper, 'Save Secret Key')

    expect(writer).toHaveBeenCalledWith(
      { familyName: 'Oratakashi Family', secretKey: KEY, createdOn: expect.any(Date) },
      { autoPrint: false },
    )
    expect(files.downloadFile).toHaveBeenCalledWith(
      expect.any(Blob),
      'Uangku-Family-Emergency-Kit.pdf',
    )
    // A download that was dispatched may never be kept: the page cannot tell.
    expect(goOn(wrapper)).toBeUndefined()
    expect(wrapper.get('button[disabled]').text()).toBe('Go to Family')

    await wrapper.get('input[type="checkbox"]').setValue(true)

    expect(goOn(wrapper)).toBeDefined()
  })

  it('lets the user confirm a key they copied by hand, without saving or printing', async () => {
    const wrapper = await open()
    expect(goOn(wrapper)).toBeUndefined()

    await wrapper.get('input[type="checkbox"]').setValue(true)

    expect(goOn(wrapper)).toBeDefined()
    expect(files.downloadFile).not.toHaveBeenCalled()
  })

  it('makes no kit once the session ended while the writer loaded', async () => {
    let release!: (w: typeof writer) => void
    load.mockReturnValue(new Promise((resolve) => (release = resolve)))
    const wrapper = await open()

    const saving = press(wrapper, 'Save Secret Key')
    useSessionStore().clear()
    release(writer)
    await saving

    expect(writer).not.toHaveBeenCalled()
    expect(files.downloadFile).not.toHaveBeenCalled()
  })

  it('opens the kit for printing', async () => {
    const wrapper = await open()

    await press(wrapper, 'Print Family Emergency Kit')

    expect(writer).toHaveBeenCalledWith(expect.anything(), { autoPrint: true })
    expect(files.openFile).toHaveBeenCalled()
  })

  it('holds the user until they confirm, then forgets the key as they leave', async () => {
    const wrapper = await open()

    expect(guard.leave!()).toBe(false)
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('before you leave')

    // Having handed the kit over is not enough.
    await press(wrapper, 'Save Secret Key')
    expect(guard.leave!()).toBe(false)
    expect(familySecrets.secretKey).toBe(KEY)

    await wrapper.get('input[type="checkbox"]').setValue(true)
    expect(guard.leave!()).toBe(true)
    expect(familySecrets.secretKey).toBe('')
    // The screen still shows what it showed while it leaves.
    expect(wrapper.text()).toContain('Go to Family')
  })

  it('lets a session that ends leave, and no longer shows the key', async () => {
    const wrapper = await open()
    await press(wrapper, 'Show Family Secret Key')
    expect(wrapper.findAll('input').some((input) => input.element.value === KEY)).toBe(true)

    // Another tab signed out: the login redirect must not be held back by the unsaved kit.
    useSessionStore().clear()
    await flushPromises()

    expect(guard.leave!()).toBe(true)
    expect(wrapper.findAll('input').some((input) => input.element.value === KEY)).toBe(false)
    expect(familySecrets.secretKey).toBe('')
  })
})
