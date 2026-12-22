import { describe, it, expect, vi } from 'vitest'

import { flushPromises, mount } from '@vue/test-utils'
import WalletCreateSheet from '../WalletCreateSheet.vue'
import { ApiError } from '@/core/network/ApiError'
import type { WalletEditor } from '@/features/wallet/presentation/walletAccount'

function mountSheet(
  props: { personalOnly?: boolean; defaultFamily?: boolean } = {},
  create = vi.fn<(name: string) => Promise<{ id: string; name: string }>>(async (name) => ({
    id: 'w-new',
    name,
  })),
  shareWith: string | null = null,
) {
  const wallets = { shareWith, nameError: () => '', create } as unknown as WalletEditor
  return { create, wrapper: mount(WalletCreateSheet, { props: { ...props, wallets } }) }
}

describe('WalletCreateSheet', () => {
  it('offers no family wallet to someone who cannot make one', () => {
    const { wrapper } = mountSheet()

    expect(wrapper.text()).not.toContain('Family Wallet')
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
  })

  it('makes a family wallet when the switch is on', async () => {
    const { create, wrapper } = mountSheet({}, undefined, 'Oratakashi Family')
    expect(wrapper.text()).toContain('For Oratakashi Family.')

    await wrapper.get('[role="switch"]').trigger('click')
    await wrapper.get('input').setValue('House')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(create).toHaveBeenCalledWith('House', true)
  })

  it('starts as a family wallet when opened from the family', async () => {
    const { create, wrapper } = mountSheet({ defaultFamily: true }, undefined, 'Oratakashi Family')

    await wrapper.get('input').setValue('House')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(create).toHaveBeenCalledWith('House', true)
  })

  it('does not mention a family wallet while the family is out of reach', () => {
    const { wrapper } = mountSheet({ personalOnly: true })

    expect(wrapper.text()).not.toContain('Family Wallet')
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)
  })

  it('creates a personal wallet and offers to open it by the id it got', async () => {
    const { create, wrapper } = mountSheet()

    await wrapper.get('input').setValue('Savings')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(create).toHaveBeenCalledWith('Savings', false)
    expect(wrapper.text()).toContain('Wallet “Savings” created')
  })

  it('shows our own words and keeps the form when the backend refuses', async () => {
    const create = vi
      .fn<(name: string) => Promise<{ id: string; name: string }>>()
      .mockRejectedValue(new ApiError(0, 'Failed to fetch'))
    const { wrapper } = mountSheet({}, create)

    await wrapper.get('input').setValue('Savings')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('Check your connection')
    expect(wrapper.text()).not.toContain('Failed to fetch')
    expect(wrapper.text()).not.toContain('created')
  })

  it('sends one request while the wallet is being made', async () => {
    let finish!: (wallet: { id: string; name: string }) => void
    const create = vi.fn<(name: string) => Promise<{ id: string; name: string }>>(
      () => new Promise((resolve) => (finish = resolve)),
    )
    const { wrapper } = mountSheet({}, create)

    await wrapper.get('input').setValue('Savings')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')
    finish({ id: 'w-new', name: 'Savings' })
    await flushPromises()

    expect(create).toHaveBeenCalledTimes(1)
  })
})
