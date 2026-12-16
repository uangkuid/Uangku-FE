import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import MemberVerifySheet from '../MemberVerifySheet.vue'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

async function open() {
  const wrapper = mount(MemberVerifySheet, { props: { userId: 'u2', name: 'Utami' } })
  await flushPromises()
  return wrapper
}

const press = (wrapper: Awaited<ReturnType<typeof open>>, label: string) =>
  wrapper
    .findAll('button')
    .find((button) => button.text() === label)!
    .trigger('click')

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
})

describe('MemberVerifySheet', () => {
  it('shows their safety number in groups', async () => {
    const wrapper = await open()

    expect(family.familyKeyUseCases.memberSafetyNumber).toHaveBeenCalledWith('u2')
    const groups = wrapper.findAll('[aria-label="Safety number"] li')
    expect(groups).toHaveLength(12)
    expect(groups[0]!.text()).toBe('11111')
  })

  it('records the comparison and closes', async () => {
    const wrapper = await open()

    await press(wrapper, 'The numbers match')

    expect(family.familyKeyUseCases.confirmSafetyNumber).toHaveBeenCalledWith(
      'u2',
      expect.stringContaining('11111'),
    )
    expect(wrapper.emitted('verified')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('says so when the keys changed meanwhile, and stays open', async () => {
    family.familyKeyUseCases.confirmSafetyNumber.mockReturnValue(false)
    const wrapper = await open()

    await press(wrapper, 'The numbers match')

    expect(wrapper.get('[role="alert"]').text()).toContain('keys changed')
    expect(wrapper.emitted('verified')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('warns when their keys are not the ones verified before', async () => {
    family.familyKeyUseCases.memberSafetyNumber.mockResolvedValue({
      userId: 'u2',
      safetyNumber: '11111 22222',
      qrPayload: 'qr',
      status: 'changed',
    })
    const wrapper = await open()

    expect(wrapper.get('[role="alert"]').text()).toContain('not the ones you verified')
  })

  it('reports a failure to read their keys, and cannot confirm', async () => {
    family.familyKeyUseCases.memberSafetyNumber.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const wrapper = await open()

    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    const confirm = wrapper.findAll('button').find((b) => b.text() === 'The numbers match')!
    expect(confirm.attributes('disabled')).toBeDefined()
  })
})
