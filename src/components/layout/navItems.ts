import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import IconFamily from '@/components/icons/IconFamily.vue'
import IconHome from '@/components/icons/IconHome.vue'
import IconReport from '@/components/icons/IconReport.vue'
import IconTransactions from '@/components/icons/IconTransactions.vue'
import IconWallet from '@/components/icons/IconWallet.vue'
import type { NavSection } from '@/router'

export interface NavItem {
  label: string
  icon: Component
  to: RouteLocationRaw
  /** The screens that mark this item as current. */
  section: NavSection
}

/* The destinations of the navigation rail and of the phone's bottom bar. The account has none: it
   opens from the header actions. */
export const mainNavItems: NavItem[] = [
  { label: 'Home', icon: IconHome, to: { name: 'home' }, section: 'home' },
  {
    label: 'Transactions',
    icon: IconTransactions,
    to: { name: 'transactions' },
    section: 'transactions',
  },
  { label: 'Wallet', icon: IconWallet, to: { name: 'wallets' }, section: 'wallets' },
  { label: 'Report', icon: IconReport, to: { name: 'report' }, section: 'report' },
]

export const sharedNavItems: NavItem[] = [
  { label: 'Family', icon: IconFamily, to: { name: 'family' }, section: 'family' },
]
