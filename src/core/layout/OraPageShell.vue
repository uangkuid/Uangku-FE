<script setup lang="ts">
import OraBottomNav from '@/core/layout/OraBottomNav.vue'
import OraNavPanel from '@/core/layout/OraNavPanel.vue'
import OraNavRail from '@/core/layout/OraNavRail.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'

defineProps<{
  /** A step of a flow, which has no bottom navigation on a phone. */
  bare?: boolean
  /** Leaves the FAB off the phone's bottom navigation. */
  noFab?: boolean
}>()

const isPhone = useIsPhone()
</script>

<!--
  The app chrome of a signed-in screen: the navigation rail, and the panel of a section that has
  one, beside the screen's `main`, or on a phone the bottom navigation under it.
-->
<template>
  <!-- A phone leaves exactly the height of `OraBottomNav` free, so a screen can end right on it. -->
  <div
    class="flex min-h-dvh max-sm:flex-col"
    :class="isPhone && !bare && 'pb-[calc(70px+max(6px,env(safe-area-inset-bottom)))]'"
  >
    <template v-if="!isPhone">
      <OraNavRail />
      <OraNavPanel />
    </template>
    <slot />
    <OraBottomNav v-if="isPhone && !bare" :no-fab="noFab" />
  </div>
</template>
