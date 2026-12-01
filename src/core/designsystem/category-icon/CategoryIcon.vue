<script setup lang="ts">
import { ref, watch } from 'vue'
import type { CategoryKey } from '@/core/model'
import { categoryIcons } from './categoryIcons'

const props = defineProps<{
  /** The vector icon, drawn when there is no picture. */
  category: CategoryKey
  /** The backend's picture of the category. */
  src?: string | null
}>()

/** Whether `src` could not be loaded: it expired, or the Content-Security-Policy blocks it. */
const failed = ref(false)
watch(
  () => props.src,
  () => (failed.value = false),
)
</script>

<!-- The design system's category icon. Its colors do not follow the theme. -->
<template>
  <!-- The backend's pictures bring their own background. -->
  <img v-if="src && !failed" :src="src" alt="" class="size-7 flex-none" @error="failed = true" />
  <span
    v-else
    class="flex size-7 flex-none rounded-corner-md bg-category-container p-1 text-on-category-container"
  >
    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path
        v-for="(path, index) in categoryIcons[category]"
        :key="index"
        :d="path.d"
        :transform="path.transform"
        :fill-rule="path.evenOdd ? 'evenodd' : undefined"
      />
    </svg>
  </span>
</template>
