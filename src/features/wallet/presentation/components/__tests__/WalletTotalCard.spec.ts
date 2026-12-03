import { describe, it, expect } from 'vitest'

import { mount } from '@vue/test-utils'
import WalletTotalCard from '../WalletTotalCard.vue'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'

function wallet(id: string, balance: number, family = false) {
  return { id, name: id, balance, family, sleeping: false } as unknown as WalletAccount
}

describe('WalletTotalCard', () => {
  it('shows both groups once the account has a family wallet', () => {
    const card = mount(WalletTotalCard, {
      props: { wallets: [wallet('a', 1_000), wallet('b', 3_000, true)] },
    })

    expect(card.text()).toContain('Personal · 1')
    expect(card.text()).toContain('Family · 1')
    expect(card.get('[role="img"]').attributes('aria-label')).toBe(
      'Personal 25 percent, Family 75 percent',
    )
  })

  it('shows only the personal group for an account without a family', () => {
    const card = mount(WalletTotalCard, { props: { wallets: [wallet('a', 1_000)] } })

    expect(card.text()).toContain('Personal · 1')
    expect(card.text()).not.toContain('Family')
  })

  it('draws an empty track for a new account', () => {
    const card = mount(WalletTotalCard, { props: { wallets: [wallet('cash', 0)] } })

    expect(card.get('[role="img"]').attributes('aria-label')).toBe('No balance yet')
  })
})
