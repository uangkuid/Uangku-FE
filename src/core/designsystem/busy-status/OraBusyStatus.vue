<script setup lang="ts">
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
</script>

<!--
  Takes a button's place while its work runs: the loading indicator and what is happening. The text
  names the wait, so the indicator is hidden from screen readers.
-->
<template>
  <div
    role="status"
    class="flex h-14 items-center justify-center gap-3 rounded-[28px] bg-secondary-container text-title-medium font-semibold text-on-secondary-container"
  >
    <OraLoadingIndicator label="Loading" :size="32" aria-hidden="true" />
    <slot />
  </div>
</template>
