<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useNavPanel } from '@/core/layout/navPanels'
import { useNavRailStore } from '@/core/layout/navRail'
import OraNavPanelItems from '@/core/layout/OraNavPanelItems.vue'

const { route, panel, fits } = useNavPanel()
/** The section's item on the rail opens and closes it. */
const { panelOpen } = storeToRefs(useNavRailStore())
</script>

<!-- The screens of the current section, beside the navigation rail. -->
<template>
  <div
    v-if="panel && fits"
    :inert="!panelOpen || undefined"
    class="sticky top-0 h-dvh min-h-180 flex-none self-start overflow-hidden bg-surface-container [transition:width_var(--motion-default-spatial)]"
    :class="panelOpen ? 'w-60' : 'w-0'"
  >
    <nav
      :aria-label="panel.title"
      class="flex h-full w-60 flex-col gap-0.5 border-l border-outline-variant px-3 pt-7.5"
    >
      <OraNavPanelItems :panel="panel" :current="route?.name" />
    </nav>
  </div>
</template>
