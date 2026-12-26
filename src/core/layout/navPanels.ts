import { computed, inject, type Component } from 'vue'
import { routeLocationKey } from 'vue-router'
import IconBook from '@/core/designsystem/icons/IconBook.vue'
import IconCashflow from '@/core/designsystem/icons/IconCashflow.vue'
import IconScales from '@/core/designsystem/icons/IconScales.vue'
import IconTable from '@/core/designsystem/icons/IconTable.vue'
import IconTrendingLines from '@/core/designsystem/icons/IconTrendingLines.vue'
import { useMediaQuery } from '@/core/designsystem/shared/useMediaQuery'
import type { NavSection } from '@/core/layout/navSection'

export interface NavPanelItem {
  label: string
  icon: Component
  /** The name of its route, which also marks it as current. */
  route: string
  /** What it takes along from the address of the screen it is opened from, like a period. */
  keeps?: string[]
}

export interface NavPanel {
  title: string
  items: NavPanelItem[]
}

const LEDGER_QUERY = ['book', 'period', 'day']

/** The sections of the navigation rail that have several screens. */
export const navPanels: Partial<Record<NavSection, NavPanel>> = {
  report: {
    title: 'Report',
    items: [
      { label: 'Cashflow', icon: IconCashflow, route: 'report' },
      { label: 'General ledger', icon: IconBook, route: 'ledger', keeps: LEDGER_QUERY },
      { label: 'Trial balance', icon: IconTable, route: 'trial-balance', keeps: LEDGER_QUERY },
      {
        label: 'Profit and loss',
        icon: IconTrendingLines,
        route: 'profit-and-loss',
        keeps: LEDGER_QUERY,
      },
      { label: 'Balance sheet', icon: IconScales, route: 'balance-sheet', keeps: LEDGER_QUERY },
    ],
  },
}

/** The panel of the section on screen, if it has one. */
export function useNavPanel() {
  // `useRoute`, but silent where a screen is mounted without a router.
  const route = inject(routeLocationKey, undefined)
  return {
    route,
    panel: computed(() => (route?.meta.section ? navPanels[route.meta.section] : undefined)),
    /** Whether the panel has room beside the rail (Tailwind's `split:`); else it is a drawer. */
    fits: useMediaQuery('(width >= 56.25rem)', true),
  }
}
