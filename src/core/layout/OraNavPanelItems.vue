<script setup lang="ts">
import { RouterLink } from 'vue-router'
import OraNavRailItem from '@/core/designsystem/nav-rail-item/OraNavRailItem.vue'
import type { NavPanel } from '@/core/layout/navPanels'

defineProps<{
  panel: NavPanel
  /** The name of the route on screen. */
  current: unknown
  titleId?: string
}>()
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
      to: { name: item.route },
      'aria-current': item.route === current ? 'page' : undefined,
    }"
    :icon="item.icon"
    :label="item.label"
    expanded
  />
</template>
