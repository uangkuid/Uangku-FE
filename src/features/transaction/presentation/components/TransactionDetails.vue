<script setup lang="ts">
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import type { useTransactionDetails } from '../composables/useTransactionDetails'
import TransactionDetailSheet from './TransactionDetailSheet.vue'

defineProps<{
  details: ReturnType<typeof useTransactionDetails>
  /** The screen hides its amounts. */
  hidden?: boolean
}>()
</script>

<!-- The sheet over a screen that lists the user's transactions. -->
<template>
  <OraOverlay>
    <TransactionDetailSheet
      v-if="details.entry"
      :key="details.entry.id"
      :entry="details.entry"
      :unreadable="details.entry.unreadable"
      :hidden="hidden"
      :removing="details.removing"
      :failure="details.failure"
      @close="details.close()"
      @edit="details.edit()"
      @remove="details.remove()"
    />
  </OraOverlay>
</template>
