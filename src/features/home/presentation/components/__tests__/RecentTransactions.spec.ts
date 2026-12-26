import { expect, it } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ledger } from '@/features/transaction/__tests__/fixtures'
import WalletRecentTransactions from '@/features/wallet/presentation/components/WalletRecentTransactions.vue'
import RecentTransactions from '../RecentTransactions.vue'

it.each([
  ['home', RecentTransactions],
  ["a wallet's page", WalletRecentTransactions],
])('shows on %s what only this device has when the rest cannot be read', (_where, component) => {
  setActivePinia(createPinia())
  const [first, second] = ledger
  const wrapper = mount(component, {
    props: { status: 'error', transactions: [{ ...first!, unsynced: 'pending' }, second!] },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
  expect(wrapper.get('[role="alert"]').text()).toContain("Couldn't load your transactions")
  expect(wrapper.findAll('li')).toHaveLength(1)
  expect(wrapper.text()).toContain('Not synced')
})
