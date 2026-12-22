import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyInviteError } from '../../../domain/model/familyInvites'
import { fakeFamilyUseCases, JOINED } from '../../__tests__/fakeFamily'
import FamilyJoinPage from '../FamilyJoinPage.vue'
import QrScanner from '../../components/QrScanner.vue'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

const router = vi.hoisted(() => ({ replace: vi.fn<(to: { name: string }) => void>() }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => router,
}))

enableAutoUnmount(afterEach)

let pinia: Pinia

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
  router.replace.mockReset()
  pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u9',
    name: 'Utami',
    email: 'utami@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
})

function open() {
  return mount(FamilyJoinPage, {
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
}

async function type(wrapper: ReturnType<typeof open>, text: string) {
  await wrapper.get('#invite-code').setValue(text)
}

async function submit(wrapper: ReturnType<typeof open>) {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

describe('FamilyJoinPage', () => {
  it('keeps the code to 8 letters and digits, in capitals, as XXXX-XXXX', async () => {
    const wrapper = open()

    await type(wrapper, 'k7qp-2mxd99')

    expect((wrapper.get('#invite-code').element as HTMLInputElement).value).toBe('K7QP-2MXD')
  })

  it('joins only once the whole code is typed', async () => {
    const wrapper = open()

    await type(wrapper, 'K7QP')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    await submit(wrapper)

    expect(family.familyInviteUseCases.joinWithCode).not.toHaveBeenCalled()
  })

  it('joins with the code, records the family in the session and goes to the Family screen', async () => {
    const wrapper = open()

    await type(wrapper, 'K7QP2MXD')
    await submit(wrapper)

    expect(family.familyInviteUseCases.joinWithCode).toHaveBeenCalledWith('K7QP-2MXD')
    expect(useSessionStore().user?.family).toEqual({ id: 'f1', role: 'Member' })
    expect(router.replace).toHaveBeenCalledWith({ name: 'family' })
    // The family's key is open: the user's own name defaults to the account's.
    expect(family.familyMemberUseCases.setDisplayName).toHaveBeenCalledWith('f1', 'Utami')
  })

  it('also goes to the Family screen when the key did not open, which asks for it there', async () => {
    family.familyInviteUseCases.joinWithCode.mockResolvedValue({
      ...JOINED,
      keyOpened: false,
      failure: { reason: 'pending' },
    })
    const wrapper = open()

    await type(wrapper, 'K7QP2MXD')
    await submit(wrapper)

    expect(useSessionStore().user?.family).toEqual({ id: 'f1', role: 'Member' })
    expect(router.replace).toHaveBeenCalledWith({ name: 'family' })
    expect(family.familyMemberUseCases.setDisplayName).not.toHaveBeenCalled()
  })

  it('says so when the code is wrong or has run out, and lets the user type another', async () => {
    family.familyInviteUseCases.joinWithCode.mockRejectedValueOnce(
      new FamilyInviteError('codeInvalid'),
    )
    const wrapper = open()

    await type(wrapper, 'K7QP2MXD')
    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'That code isn’t right, or it has run out. Use the current one.',
    )
    expect(useSessionStore().user?.family).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()

    await type(wrapper, 'K7QP2MXE')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('keeps the membership but does not move the user who left the page meanwhile', async () => {
    let resolve!: (value: typeof JOINED) => void
    family.familyInviteUseCases.joinWithCode.mockReturnValueOnce(
      new Promise<typeof JOINED>((done) => (resolve = done)),
    )
    const wrapper = open()

    await type(wrapper, 'K7QP2MXD')
    await wrapper.get('form').trigger('submit')
    wrapper.unmount()
    resolve({ ...JOINED })
    await flushPromises()

    expect(useSessionStore().user?.family).toEqual({ id: 'f1', role: 'Member' })
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('does not join by code while a scanned invitation is being read', async () => {
    family.familyInviteUseCases.readInvite.mockReturnValueOnce(new Promise(() => {}))
    const wrapper = open()

    wrapper.findComponent(QrScanner).vm.$emit('scan', 'frame-1')
    await type(wrapper, 'K7QP2MXD')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(family.familyInviteUseCases.joinWithCode).not.toHaveBeenCalled()
  })

  it('says so when the invitation has ended', async () => {
    family.familyInviteUseCases.joinWithCode.mockRejectedValueOnce(new FamilyInviteError('gone'))
    const wrapper = open()

    await type(wrapper, 'K7QP2MXD')
    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'This invitation has ended. Ask the admin for a new one.',
    )
  })
})
