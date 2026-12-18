<script setup lang="ts">
import { computed } from 'vue'
import { safetyNumberGroups } from '@/features/family/presentation/memberName'

const props = defineProps<{ safetyNumber: string }>()

const groups = computed(() => safetyNumberGroups(props.safetyNumber))
</script>

<!-- A safety number as its 12 groups of digits, to read out or compare. -->
<template>
  <ol
    aria-label="Safety number"
    class="grid grid-cols-3 gap-x-4 gap-y-2 rounded-corner-xl bg-surface-container-low px-5 py-4 font-mono text-title-medium tabular-nums"
  >
    <li v-for="(group, index) in groups" :key="index">{{ group }}</li>
  </ol>
</template>
