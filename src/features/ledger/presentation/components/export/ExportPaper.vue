<script setup lang="ts">
defineProps<{ type: 'pdf' | 'csv' }>()

/** How long the names of its rows are. */
const LINES = ['w-[45%]', 'w-[32%]', 'w-[38%]', 'w-[27%]']
</script>

<!-- A drawn sheet of paper with a report on it, placed, sized and tilted by the caller. -->
<template>
  <span
    aria-hidden="true"
    class="absolute flex flex-col overflow-hidden rounded-xl border border-on-surface bg-surface-container-lowest p-2.5"
  >
    <template v-if="type === 'pdf'">
      <span class="h-6 flex-none rounded-lg bg-primary-container"></span>
      <span class="mt-3 flex flex-col gap-2">
        <span v-for="line in LINES" :key="line" class="flex justify-between">
          <span class="h-1 rounded-full bg-outline-variant" :class="line"></span>
          <span class="h-1 w-[25%] rounded-full bg-outline-variant"></span>
        </span>
      </span>
      <span class="mt-auto h-3 flex-none rounded-md bg-secondary-container"></span>
    </template>
    <template v-else>
      <span class="h-3 flex-none rounded bg-secondary-container"></span>
      <span class="mt-1.5 grid grid-cols-3 gap-x-1 gap-y-1.5">
        <span
          v-for="cell in 18"
          :key="cell"
          class="h-2 rounded-xs bg-surface-container-highest"
        ></span>
      </span>
    </template>
  </span>
</template>
