import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { ApiError } from '@/core/network/ApiError'
import { useSessionStore } from '@/core/session/sessionStore'
import { fakeFamilyUseCases } from '../../__tests__/fakeFamily'
import { familySecrets } from '../../familySecrets'
import FamilyCreatePage from '../FamilyCreatePage.vue'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

enableAutoUnmount(afterEach)

let pinia: Pinia

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
  pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
  familySecrets.clear()
})

function open() {
  return mount(FamilyCreatePage, {
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
}

async function submit(wrapper: ReturnType<typeof open>, name: string) {
  await wrapper.get('#family-name').setValue(name)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

describe('FamilyCreatePage', () => {
  it('asks for a name of at least three characters', async () => {
    const wrapper = open()

    await submit(wrapper, '')
    expect(wrapper.text()).toContain('Family name is required')
    await submit(wrapper, 'ab')
    expect(wrapper.text()).toContain('Use at least 3 characters')

    expect(family.familyKeyUseCases.createFamily).not.toHaveBeenCalled()
  })

  it('makes the family, keeps its Secret Key for the kit and leads on to it', async () => {
    const wrapper = open()

    await submit(wrapper, 'Oratakashi Family')

    expect(family.familyKeyUseCases.createFamily).toHaveBeenCalledWith('Oratakashi Family')
    expect(familySecrets.secretKey).toBe('UANGKU-F3WN-P8LC-J6Y-2DA')
    expect(wrapper.get('[role="status"]').text()).toContain('Oratakashi Family created.')
    const kit = wrapper
      .findAllComponents(RouterLinkStub)
      .find((link) => link.text().includes('Emergency Kit'))
    expect(kit?.props('to')).toEqual({ name: 'family-kit' })
    expect(useSessionStore().user?.family).toEqual({ id: 'f-new', role: 'Owner' })
  })

  it('says why it failed, and lets the user try again', async () => {
    family.familyKeyUseCases.createFamily.mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    const wrapper = open()

    await submit(wrapper, 'Oratakashi Family')

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'Couldn’t create your family. Check your connection and try again.',
    )
    expect(familySecrets.secretKey).toBe('')
    expect(useSessionStore().user?.family).toBeNull()

    await submit(wrapper, 'Oratakashi Family')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(family.familyKeyUseCases.createFamily).toHaveBeenCalledTimes(2)
  })
})
