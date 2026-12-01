<script setup lang="ts">
import { inject } from 'vue'
import { routeLocationKey, RouterLink } from 'vue-router'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import { mainNavItems, sharedNavItems, type NavItem } from '@/core/layout/navItems'
import OraFab from '@/core/designsystem/fab/OraFab.vue'
import OraNavBar from '@/core/designsystem/nav-bar/OraNavBar.vue'
import OraNavBarItem from '@/core/designsystem/nav-bar/OraNavBarItem.vue'
import { useTransactionFormStore } from '@/core/layout/transactionForm'

defineProps<{
  /** For a screen that offers its own way to start, such as the family onboarding. */
  noFab?: boolean
}>()

const items = [...mainNavItems, ...sharedNavItems]

const transactionForm = useTransactionFormStore()
/** `useRoute`, but silent where the bar is mounted without a router. */
const route = inject(routeLocationKey, undefined)

/** A `RouterLink` marks only its own route; a section also covers the screens under it. */
function currentAttrs(item: NavItem) {
  return route?.meta.section === item.section ? { 'aria-current': 'page' } : {}
}
</script>

<!-- The app chrome of a phone: the bottom navigation bar, with the FAB above its end. -->
<template>
  <div class="fixed inset-x-0 bottom-0 z-30">
    <div v-if="!noFab" class="absolute right-4 bottom-full mb-4 flex">
      <OraFab label="New transaction" aria-haspopup="dialog" @click="transactionForm.open()">
        <IconPlus />
      </OraFab>
    </div>
    <OraNavBar label="Main" class="gap-0! px-0.5 py-1.5 pb-[max(6px,env(safe-area-inset-bottom))]">
      <OraNavBarItem
        v-for="item in items"
        :key="item.label"
        :as="RouterLink"
        v-bind="{ to: item.to, ...currentAttrs(item) }"
        :icon="item.icon"
        :label="item.label"
        class="[&>span:last-child]:max-w-none [&>span:last-child]:overflow-visible [&>span:last-child]:text-[11px] [&>span:last-child]:tracking-normal"
      />
    </OraNavBar>
  </div>
</template>
