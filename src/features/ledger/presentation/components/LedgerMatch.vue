<script setup lang="ts">
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
</script>

<!-- Says that the figures under a heading add up. -->
<template>
  <span
    class="inline-flex min-h-8 items-center gap-2 rounded-full bg-success-container px-3 text-label-large text-on-success-container"
  >
    <IconCheck class="size-4.5" />
    <slot />
  </span>
</template>
