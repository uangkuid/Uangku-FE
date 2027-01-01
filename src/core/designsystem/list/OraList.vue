<script setup lang="ts">
import OraAnimatedList from '@/core/designsystem/animated-list/OraAnimatedList.vue'

defineProps<{
  /** Items animate as they come and go. Each needs a `key`. */
  animated?: boolean
}>()
</script>

<!-- M3 Expressive segmented list. Fill it with OraListItem. -->
<template>
  <component :is="animated ? OraAnimatedList : 'ul'" class="flex flex-col gap-0.75">
    <slot />
  </component>
</template>
