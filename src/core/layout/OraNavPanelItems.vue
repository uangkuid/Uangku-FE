<script setup lang="ts">
import { RouterLink, type RouteLocationNormalizedLoaded } from 'vue-router'
import OraNavRailItem from '@/core/designsystem/nav-rail-item/OraNavRailItem.vue'
import type { NavPanel, NavPanelItem } from '@/core/layout/navPanels'

const props = defineProps<{
  panel: NavPanel
  /** The route on screen. */
  current?: RouteLocationNormalizedLoaded
  titleId?: string
}>()

function queryOf({ keeps = [] }: NavPanelItem) {
  const query = props.current?.query ?? {}
  return Object.fromEntries(keeps.filter((key) => query[key]).map((key) => [key, query[key]]))
}
</script>

<!-- What the panel beside the rail and the phone's drawer both hold. -->
<template>
  <p :id="titleId" class="px-4 pb-3 font-display text-title-large font-semibold">
    {{ panel.title }}
  </p>
  <OraNavRailItem
    v-for="item in panel.items"
    :key="item.route"
    :as="RouterLink"
    v-bind="{
      to: { name: item.route, query: queryOf(item) },
      'aria-current': item.route === current?.name ? 'page' : undefined,
    }"
    :icon="item.icon"
    :label="item.label"
    expanded
  />
</template>
