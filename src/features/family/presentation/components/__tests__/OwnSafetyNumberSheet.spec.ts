import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import OwnSafetyNumberSheet from '../OwnSafetyNumberSheet.vue'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
})

describe('OwnSafetyNumberSheet', () => {
  it('shows the user’s own number in groups, without a family key', async () => {
    const wrapper = mount(OwnSafetyNumberSheet)
    await flushPromises()

    const groups = wrapper.findAll('[aria-label="Safety number"] li')
    expect(groups).toHaveLength(12)
    expect(groups[0]!.text()).toBe('54321')
    expect(family.familyKeyUseCases.openFamilyKey).not.toHaveBeenCalled()
  })

  it('says so when the keys cannot be read', async () => {
    family.familyKeyUseCases.ownSafetyNumber.mockRejectedValue(new Error('locked'))
    const wrapper = mount(OwnSafetyNumberSheet)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain("Couldn't read your safety number")
    expect(wrapper.find('[aria-label="Safety number"]').exists()).toBe(false)
  })

  it('closes with Done', async () => {
    const wrapper = mount(OwnSafetyNumberSheet)
    await flushPromises()

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Done')!
      .trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
