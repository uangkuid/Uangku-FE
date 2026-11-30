<script setup lang="ts">
import OraBottomNav from '@/components/layout/OraBottomNav.vue'
import OraNavRail from '@/components/layout/OraNavRail.vue'
import { useIsPhone } from '@/components/ui/shared/useIsPhone'

defineProps<{
  /** A step of a flow, which has no bottom navigation on a phone. */
  bare?: boolean
  /** Leaves the FAB off the phone's bottom navigation. */
  noFab?: boolean
}>()

const isPhone = useIsPhone()
</script>

<!--
  The app chrome of a signed-in screen: the navigation rail beside the screen's `main`, or on a phone
  the bottom navigation under it.
-->
<template>
  <div class="flex min-h-dvh max-sm:flex-col" :class="isPhone && !bare && 'pb-20'">
    <OraNavRail v-if="!isPhone" />
    <slot />
    <OraBottomNav v-if="isPhone && !bare" :no-fab="noFab" />
  </div>
</template>
