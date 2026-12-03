import { describe, it, expect, vi } from 'vitest'

import { mount } from '@vue/test-utils'
import WalletCreateSheet from '../WalletCreateSheet.vue'
import type { WalletEditor } from '@/features/wallet/presentation/walletAccount'

function mountSheet(props: { personalOnly?: boolean; initialFamily?: boolean } = {}) {
  const create = vi.fn<(name: string, family: boolean) => { id: string; name: string }>((name) => ({
    id: 'w-new',
    name,
  }))
  const wallets = { nameError: () => '', create } as unknown as WalletEditor
  return { create, wrapper: mount(WalletCreateSheet, { props: { ...props, wallets } }) }
}

describe('WalletCreateSheet', () => {
  it('offers a family wallet', () => {
    const { wrapper } = mountSheet()

    expect(wrapper.text()).toContain('Family Wallet')
    expect(wrapper.find('[role="switch"]').exists()).toBe(true)
  })

  it('offers only a personal wallet while the family is out of reach', async () => {
    const { create, wrapper } = mountSheet({ personalOnly: true, initialFamily: true })

    expect(wrapper.text()).not.toContain('Family Wallet')
    expect(wrapper.find('[role="switch"]').exists()).toBe(false)

    await wrapper.get('input').setValue('Savings')
    await wrapper.get('form').trigger('submit')

    expect(create).toHaveBeenCalledWith('Savings', false)
  })

  it('saves a personal wallet once the family goes out of reach while it is open', async () => {
    const { create, wrapper } = mountSheet({ initialFamily: true })

    await wrapper.setProps({ personalOnly: true })
    await wrapper.get('input').setValue('Savings')
    await wrapper.get('form').trigger('submit')

    expect(create).toHaveBeenCalledWith('Savings', false)
  })
})
