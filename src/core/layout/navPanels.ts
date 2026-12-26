import { computed, inject, type Component } from 'vue'
import { routeLocationKey } from 'vue-router'
import IconBook from '@/core/designsystem/icons/IconBook.vue'
import IconCashflow from '@/core/designsystem/icons/IconCashflow.vue'
import { useMediaQuery } from '@/core/designsystem/shared/useMediaQuery'
import type { NavSection } from '@/core/layout/navSection'

export interface NavPanelItem {
  label: string
  icon: Component
  /** The name of its route, which also marks it as current. */
  route: string
}

export interface NavPanel {
  title: string
  items: NavPanelItem[]
}

/** The sections of the navigation rail that have several screens. */
export const navPanels: Partial<Record<NavSection, NavPanel>> = {
  report: {
    title: 'Report',
    items: [
      { label: 'Cashflow', icon: IconCashflow, route: 'report' },
      { label: 'General ledger', icon: IconBook, route: 'ledger' },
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
