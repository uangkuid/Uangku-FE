import { describe, it, expect } from 'vitest'

import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import FamilyKeySheet from '../FamilyKeySheet.vue'
import { useFamilyAccessStore } from '@/features/family/presentation/stores/familyAccess'

function mountSheet() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const access = useFamilyAccessStore()
  access.lock()
  return { access, wrapper: mount(FamilyKeySheet, { global: { plugins: [pinia] } }) }
}

describe('FamilyKeySheet', () => {
  it('asks for the key and stays locked while the field is empty', async () => {
    const { access, wrapper } = mountSheet()

    await wrapper.get('form').trigger('submit')

    expect(wrapper.get('[role="alert"]').text()).toBe('Enter your Family Secret Key.')
    expect(access.locked).toBe(true)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('opens the family and closes once a key is saved', async () => {
    const { access, wrapper } = mountSheet()

    await wrapper.get('input').setValue('FAM-1234')
    await wrapper.get('form').trigger('submit')

    expect(access.locked).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
