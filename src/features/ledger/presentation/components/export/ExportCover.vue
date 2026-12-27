<script setup lang="ts">
import type { Component } from 'vue'
import ExportPaper from './ExportPaper.vue'
import ExportSticker from './ExportSticker.vue'

defineProps<{
  /** Of the report. */
  icon: Component
  /** Lower, to leave room for what there is to choose. */
  short?: boolean
  /** Without its stickers: something went wrong. */
  calm?: boolean
}>()
</script>

<!-- What comes out of the export, on top of its sheet. -->
<template>
  <div
    aria-hidden="true"
    class="relative flex-none overflow-hidden rounded-[28px] bg-primary-container"
    :class="short ? 'h-32' : 'h-38 max-sm:h-32'"
  >
    <template v-if="!calm">
      <ExportSticker
        shape="burst"
        tone="gold"
        class="bottom-5 left-1/2 -ml-34.5 size-18 -rotate-8"
      />
    </template>
    <ExportPaper type="pdf" class="-bottom-4 left-1/2 -ml-18.5 h-30 w-23 -rotate-8" />
    <ExportPaper type="csv" class="-bottom-1 left-1/2 -ml-1 h-30 w-23 rotate-7" />
    <template v-if="!calm">
      <ExportSticker
        shape="square"
        tone="tertiary"
        class="bottom-7 left-1/2 ml-22 size-15 rotate-10"
      >
        <component :is="icon" />
      </ExportSticker>
      <ExportSticker shape="scallop" tone="secondary" class="top-3.5 left-1/2 -ml-43 size-10" />
      <ExportSticker shape="blob" tone="secondary" class="top-3 left-1/2 ml-35 size-8" />
    </template>
  </div>
</template>
