import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyInviteError } from '@/features/family/domain/model/familyInvites'
import FamilyInvitationPage from '../FamilyInvitationPage.vue'
import { fakeFamilyUseCases, JOINED } from '../../__tests__/fakeFamily'
import { familySecrets } from '../../familySecrets'
import { scannedInvite } from '../../scannedInvite'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

const router = vi.hoisted(() => ({ replace: vi.fn<(to: unknown) => Promise<void>>() }))
const leave = vi.hoisted(() => ({ guard: null as null | (() => boolean) }))
vi.mock('vue-router', async (original) => ({
  ...(await original<typeof import('vue-router')>()),
  useRouter: () => router,
  onBeforeRouteLeave: (guard: () => boolean) => (leave.guard = guard),
}))

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
  router.replace.mockReset()
  setActivePinia(createPinia())
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@email.com',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
  familySecrets.clear()
  scannedInvite.qrFrame = 'frame-1'
  scannedInvite.preview = {
    invitationId: 'i1',
    familyName: 'Keluarga Orata',
    inviterName: 'Ayah',
    memberCount: 2,
    expiresAt: '2027-01-01T00:00:00Z',
    hasSecretKey: true,
    familyKeyFingerprint: 'fp',
  }
})

function open() {
  return mount(FamilyInvitationPage, {
    global: {
      stubs: {
        RouterLink: RouterLinkStub,
        FamilyFlowLayout: { template: '<div><slot /></div>' },
        FamilyNetworkPanel: true,
      },
    },
  })
}

async function join(wrapper: ReturnType<typeof open>) {
  const button = wrapper.findAll('button').find((b) => b.text() === 'Join family')!
  await button.trigger('click')
  await flushPromises()
}

describe('FamilyInvitationPage', () => {
  it('shows who invites, and joins nothing by itself', () => {
    const wrapper = open()

    expect(wrapper.text()).toContain('Keluarga Orata has invited you')
    expect(wrapper.text()).toContain('Invited by Ayah')
    expect(wrapper.text()).toContain('2 members')
    expect(family.familyInviteUseCases.joinWithQr).not.toHaveBeenCalled()
  })

  it('hands the Secret Key from the QR to the Family Kit step', async () => {
    family.familyInviteUseCases.joinWithQr.mockResolvedValue({
      ...JOINED,
      keyOpened: true,
      secretKey: 'SECRET',
    })

    await join(open())

    expect(family.familyInviteUseCases.joinWithQr).toHaveBeenCalledWith('frame-1')
    expect(familySecrets.secretKey).toBe('SECRET')
    expect(familySecrets.familyName).toBe('Keluarga Orata')
    expect(router.replace).toHaveBeenCalledWith({ name: 'family-join-kit' })
  })

  it('goes to the Family screen when the key is not open', async () => {
    family.familyInviteUseCases.joinWithQr.mockResolvedValue({ ...JOINED, keyOpened: false })

    await join(open())

    expect(familySecrets.secretKey).toBe('')
    expect(router.replace).toHaveBeenCalledWith({ name: 'family' })
  })

  it('keeps the key for another try when the family did not open, without joining again', async () => {
    family.familyInviteUseCases.joinWithQr.mockResolvedValue({
      ...JOINED,
      keyOpened: false,
      failure: null,
      secretKey: 'SECRET',
      familyKeyFingerprint: 'fp',
    })
    const wrapper = open()
    await join(wrapper)

    expect(router.replace).not.toHaveBeenCalled()
    expect(leave.guard!()).toBe(false)

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Try again')!
      .trigger('click')
    await flushPromises()

    expect(family.familyKeyUseCases.openFamilyKeyWithSecret).toHaveBeenCalledWith(
      JOINED.familyId,
      'SECRET',
      'fp',
    )
    expect(family.familyInviteUseCases.joinWithQr).toHaveBeenCalledTimes(1)
    expect(familySecrets.secretKey).toBe('SECRET')
    expect(router.replace).toHaveBeenCalledWith({ name: 'family-join-kit' })
  })

  it('cannot be left while the join is on its way', async () => {
    family.familyInviteUseCases.joinWithQr.mockReturnValue(new Promise(() => {}))
    const wrapper = open()
    expect(leave.guard!()).toBe(true)

    await join(wrapper)

    expect(leave.guard!()).toBe(false)
  })

  it('asks for a new scan when the code in the QR has run out', async () => {
    family.familyInviteUseCases.joinWithQr.mockRejectedValue(new FamilyInviteError('codeInvalid'))
    const wrapper = open()

    await join(wrapper)

    expect(wrapper.text()).toContain('Scan again')
    expect(wrapper.findAll('button').some((b) => b.text() === 'Join family')).toBe(false)
  })

  it('forgets the scan when it is left', () => {
    open().unmount()

    expect(scannedInvite.qrFrame).toBe('')
    expect(scannedInvite.preview).toBeNull()
  })
})
