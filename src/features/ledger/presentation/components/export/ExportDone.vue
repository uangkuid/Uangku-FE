<script setup lang="ts">
import { onMounted, useTemplateRef, type Component } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconDocument from '@/core/designsystem/icons/IconDocument.vue'
import IconTable from '@/core/designsystem/icons/IconTable.vue'
import ExportPaper from './ExportPaper.vue'
import ExportSticker from './ExportSticker.vue'

defineProps<{
  /** Of the report. */
  icon: Component
  title: string
  type: 'pdf' | 'csv'
  fileName: string
}>()

// The button that made the file is gone: what came of it is read out from here.
const heading = useTemplateRef('heading')
onMounted(() => heading.value?.focus({ preventScroll: true }))
</script>

<!-- The file was handed to the browser. -->
<template>
  <div class="flex min-h-full flex-col items-center justify-center gap-6 px-7 pt-2 pb-12">
    <div aria-hidden="true" class="relative h-46 w-full flex-none">
      <ExportSticker shape="blob" tone="primary" class="-top-2 left-1/2 -ml-30 size-50" />
      <ExportSticker
        shape="burst"
        tone="gold"
        class="top-24 left-1/2 -ml-34.5 size-19 -rotate-10"
      />
      <ExportPaper :type="type" class="top-6 left-1/2 -ml-12.5 h-34 w-26 -rotate-6" />
      <ExportSticker
        shape="scallop"
        tone="secondary"
        class="top-23 left-1/2 ml-7.5 size-21 rotate-8"
      >
        <IconCheck />
      </ExportSticker>
      <ExportSticker
        shape="square"
        tone="tertiary"
        class="top-3.5 left-1/2 ml-18.5 size-14 rotate-12"
      >
        <component :is="icon" />
      </ExportSticker>
    </div>
    <div class="flex flex-col gap-2 text-center">
      <h3 ref="heading" tabindex="-1" class="text-headline-small font-medium outline-none">
        Your file is ready
      </h3>
      <p class="text-body-medium text-on-surface-variant">Look for it in your downloads.</p>
    </div>
    <div
      class="flex w-full items-center gap-3.5 rounded-[24px] bg-surface-container-lowest px-4 py-3.5"
    >
      <span
        class="flex size-11 flex-none items-center justify-center rounded-2xl bg-primary-container text-on-primary-container"
      >
        <IconDocument v-if="type === 'pdf'" />
        <IconTable v-else />
      </span>
      <span class="flex min-w-0 flex-col gap-0.5">
        <span class="truncate text-body-large font-medium">{{ title }}</span>
        <span class="text-body-medium break-all text-on-surface-variant">{{ fileName }}</span>
      </span>
    </div>
  </div>
</template>
