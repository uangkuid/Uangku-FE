<script setup lang="ts">
import OraNavRail from '@/core/layout/OraNavRail.vue'
</script>

<!-- The app chrome of a signed-in screen: the navigation rail beside the screen's `main`. -->
<template>
  <div class="flex min-h-dvh">
    <OraNavRail />
    <slot />
  </div>
</template>
