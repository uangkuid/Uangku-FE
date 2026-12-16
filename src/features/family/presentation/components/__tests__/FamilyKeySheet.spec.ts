import { beforeEach, describe, it, expect, vi } from 'vitest'

import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import FamilyKeySheet from '../FamilyKeySheet.vue'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

function mountSheet(props: { returnFocus?: HTMLElement | null } = {}, attachTo?: HTMLElement) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: { id: 'f1', role: 'Member' },
  })
  return mount(FamilyKeySheet, { props, global: { plugins: [pinia] }, attachTo })
}

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
})

describe('FamilyKeySheet', () => {
  it('asks for the key and stays locked while the field is empty', async () => {
    const wrapper = mountSheet()

    await wrapper.get('form').trigger('submit')

    expect(wrapper.get('[role="alert"]').text()).toBe('Enter your Family Secret Key.')
    expect(family.familyKeyUseCases.openFamilyKeyWithSecret).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('opens the family with the key and closes', async () => {
    const wrapper = mountSheet()

    await wrapper.get('input').setValue('UANGKU-F3WN-P8LC-J6Y-2DA')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(family.familyKeyUseCases.openFamilyKeyWithSecret).toHaveBeenCalledWith(
      'f1',
      'UANGKU-F3WN-P8LC-J6Y-2DA',
    )
    expect(useFamilyStore().status).toBe('ready')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('keeps the sheet open and says so when the key is wrong', async () => {
    family.familyKeyUseCases.openFamilyKeyWithSecret.mockRejectedValue(
      new FamilyKeyError({ reason: 'wrongSecretKey' }),
    )
    const wrapper = mountSheet()

    await wrapper.get('input').setValue('UANGKU-WRONG')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'That isn’t this family’s Secret Key. Check it and try again.',
    )
    expect(wrapper.emitted('close')).toBeUndefined()
    // Typing again clears the message.
    await wrapper.get('input').setValue('UANGKU-WRONG2')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('hands focus to returnFocus when the control that opened it is gone', () => {
    const opener = document.body.appendChild(document.createElement('button'))
    const heading = document.body.appendChild(document.createElement('h1'))
    heading.tabIndex = -1
    opener.focus()

    const wrapper = mountSheet({ returnFocus: heading }, document.body)
    // Entering the key removes the button that opened the sheet, along with the lock.
    opener.remove()
    wrapper.unmount()

    expect(document.activeElement).toBe(heading)
    heading.remove()
  })
})
