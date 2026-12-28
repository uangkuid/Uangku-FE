<script setup lang="ts">
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'

defineProps<{
  /** Small line above the title. */
  overline?: string
  title: string
}>()
</script>

<!--
  The heading of a screen. The default slot holds the screen's own actions, before the app's; they
  are left out on a phone, where `phone` takes their place. `leading` is for a menu or back button.
-->
<template>
  <header class="flex flex-wrap items-center justify-between gap-4 max-sm:flex-nowrap max-sm:gap-2">
    <slot name="leading" />
    <div class="flex min-w-0 flex-col gap-0.5">
      <span v-if="overline" class="text-label-large text-on-surface-variant max-sm:text-body-small">
        {{ overline }}
      </span>
      <h1
        class="font-display text-display-small font-bold tracking-[-0.5px] max-sm:truncate max-sm:text-title-large max-sm:font-bold"
      >
        {{ title }}
      </h1>
    </div>
    <div class="ml-auto flex flex-wrap items-center justify-end gap-4">
      <!-- A phone has no room for them: the FAB and the screen itself offer the same. -->
      <div class="contents max-sm:hidden"><slot /></div>
      <div class="flex items-center gap-2">
        <slot name="phone" />
        <OraHeaderActions />
      </div>
    </div>
  </header>
</template>
