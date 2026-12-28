<script setup lang="ts">
import IconSnooze from '@/core/designsystem/icons/IconSnooze.vue'

defineProps<{
  /** Writes "Asleep" beside the icon. */
  labelled?: boolean
}>()
</script>

<!-- Marks a wallet that is asleep: it takes no new transactions. -->
<template>
  <span
    class="flex flex-none items-center gap-1.5 rounded-corner-lg bg-surface-container px-2 py-1 text-on-surface-variant"
    :class="labelled && 'pr-2.5'"
    :role="labelled ? undefined : 'img'"
    :aria-label="labelled ? undefined : 'Sleeping'"
    title="Sleeping wallet"
  >
    <IconSnooze class="size-3.5" />
    <span v-if="labelled" class="text-[11px] leading-3.5 font-medium">Asleep</span>
  </span>
</template>
