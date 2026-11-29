<script setup lang="ts">
import OraHeaderActions from '@/components/layout/OraHeaderActions.vue'

defineProps<{
  /** Small line above the title. */
  overline: string
  title: string
}>()
</script>

<!-- The heading of a screen. The default slot holds the screen's own actions, before the app's. -->
<template>
  <header class="flex flex-wrap items-center justify-between gap-4">
    <div class="flex min-w-0 flex-col gap-0.5">
      <span class="text-label-large text-on-surface-variant">{{ overline }}</span>
      <h1 class="font-display text-display-small font-bold tracking-[-0.5px]">{{ title }}</h1>
    </div>
    <div class="ml-auto flex flex-wrap items-center justify-end gap-4">
      <slot />
      <OraHeaderActions />
    </div>
  </header>
</template>
