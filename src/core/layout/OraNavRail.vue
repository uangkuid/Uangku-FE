<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { RouterLink } from 'vue-router'
import logoUrl from '@/assets/orata-logo.svg'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import IconMenu from '@/core/designsystem/icons/IconMenu.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import { mainNavItems, sharedNavItems, type NavItem } from '@/core/layout/navItems'
import { useNavPanel } from '@/core/layout/navPanels'
import OraDivider from '@/core/designsystem/divider/OraDivider.vue'
import OraFab from '@/core/designsystem/fab/OraFab.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraNavRailItem from '@/core/designsystem/nav-rail-item/OraNavRailItem.vue'
import { useNavRailStore } from '@/core/layout/navRail'
import { useTransactionFormStore } from '@/core/layout/transactionForm'

const transactionForm = useTransactionFormStore()
const { route, panel, fits } = useNavPanel()

/** Collapsed (icons over labels) or expanded (96px or 240px wide). */
const { expanded, panelOpen } = storeToRefs(useNavRailStore())

function attrsOf(item: NavItem) {
  // A `RouterLink` marks only its own route; a section also covers the screens under it.
  if (route?.meta.section !== item.section) return { as: RouterLink, to: item.to }
  const current = { 'aria-current': 'page' }
  if (!panel.value || !fits.value) return { as: RouterLink, to: item.to, ...current }
  // Its screens are in the panel, which the current section's item opens and closes.
  return {
    ...current,
    'aria-expanded': panelOpen.value,
    onClick: () => (panelOpen.value = !panelOpen.value),
  }
}
</script>

<template>
  <nav
    aria-label="Main"
    class="sticky top-0 flex h-dvh min-h-180 flex-none flex-col gap-2 self-start overflow-hidden bg-surface-container pt-5 pb-4 [transition:width_var(--motion-default-spatial),padding_var(--motion-default-spatial)]"
    :class="expanded ? 'w-60 px-3' : 'w-24 items-center'"
  >
    <div class="flex w-full items-center gap-2" :class="expanded ? 'pl-2' : 'flex-col'">
      <OraIconButton
        :label="expanded ? 'Collapse navigation' : 'Expand navigation'"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <IconMenu />
      </OraIconButton>
      <RouterLink
        v-if="expanded"
        :to="{ name: 'home' }"
        class="focus-ring mr-auto ml-2 flex items-center rounded-corner-sm"
        aria-label="Orata home"
      >
        <img :src="logoUrl" alt="Orata" width="104" height="40" class="h-10 w-26" />
      </RouterLink>
    </div>

    <OraFab
      label="New transaction"
      aria-haspopup="dialog"
      :extended="expanded"
      class="mt-1 mb-4"
      :class="{ 'ml-1 self-start': expanded }"
      @click="transactionForm.open()"
    >
      <IconPlus />
    </OraFab>

    <div class="flex w-full flex-col" :class="expanded ? 'gap-0.5' : 'gap-1'">
      <template v-for="(items, group) in [mainNavItems, sharedNavItems]" :key="group">
        <template v-if="group === 1">
          <OraDivider :class="expanded ? 'mx-4 my-2' : 'my-1 w-10 self-center!'" />
          <span
            v-if="expanded"
            class="px-4 py-1 text-label-medium font-semibold text-on-surface-variant"
          >
            Shared
          </span>
        </template>

        <OraNavRailItem
          v-for="item in items"
          :key="item.label"
          v-bind="attrsOf(item)"
          :icon="item.icon"
          :label="item.label"
          :expanded="expanded"
        />
      </template>
    </div>

    <div
      class="mt-auto flex flex-none items-center gap-3 bg-surface-container-lowest text-primary"
      :class="
        expanded ? 'rounded-corner-lg-inc px-3.5 py-3' : 'size-12 justify-center rounded-corner-lg'
      "
      title="End-to-end encrypted — only your devices can read your amounts, notes and wallet names."
    >
      <IconLock class="flex-none" width="20" height="20" />
      <span v-if="expanded" class="flex flex-col gap-0.5">
        <span class="text-label-medium font-semibold text-on-surface">End-to-end encrypted</span>
        <span class="text-body-small text-on-surface-variant">
          Only your devices can read amounts, notes and wallet names.
        </span>
      </span>
    </div>
  </nav>
</template>
