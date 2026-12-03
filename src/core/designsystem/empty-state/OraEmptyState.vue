<script setup lang="ts">
defineProps<{
  title: string
  description: string
}>()
</script>

<!--
  What a list or a chart shows before it has anything to show: an icon in the `icon` slot, a title, a
  line of help and, in the default slot, the action that fills it. Uangku's own (M3 has no empty state).
-->
<template>
  <div class="flex flex-col items-center gap-2 px-4 py-8 text-center">
    <span
      v-if="$slots.icon"
      class="mb-1 flex size-14 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container [&>svg]:size-6"
      aria-hidden="true"
    >
      <slot name="icon" />
    </span>
    <p class="text-title-small font-semibold">{{ title }}</p>
    <p class="max-w-[32ch] text-body-medium text-on-surface-variant">{{ description }}</p>
    <div v-if="$slots.default" class="mt-2">
      <slot />
    </div>
  </div>
</template>
