<script setup lang="ts">
import OraTag from '@/core/designsystem/tag/OraTag.vue'
import { UNSYNCED_TAG } from '../transactionEntry'

defineProps<{ state: 'pending' | 'failed' }>()
</script>

<!-- Marks a transaction that only this device has. -->
<template>
  <OraTag :color="state === 'failed' ? 'error' : 'warning'">{{ UNSYNCED_TAG[state] }}</OraTag>
</template>
