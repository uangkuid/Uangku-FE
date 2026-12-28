<script setup lang="ts">
import { computed } from 'vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useMemberNames } from '@/features/family/presentation/composables/useMemberNames'
import type { useTransactionDetails } from '../composables/useTransactionDetails'
import { tagOf } from '../transactionEntry'
import TransactionDetailSheet from './TransactionDetailSheet.vue'

const props = defineProps<{
  details: ReturnType<typeof useTransactionDetails>
  /** The screen hides its amounts. */
  hidden?: boolean
}>()

const nameOf = useMemberNames()
/** Only in a family wallet is it someone else's too. */
const recordedBy = computed(() => {
  const entry = props.details.entry
  return entry?.family ? nameOf(entry.recordedBy) : undefined
})
</script>

<!-- The sheet over a screen that lists the user's transactions. -->
<template>
  <OraOverlay>
    <TransactionDetailSheet
      v-if="details.entry"
      :key="details.entry.id"
      :entry="details.entry"
      :unreadable="details.entry.unreadable"
      :unverified="details.entry.unverified"
      :recorded-by="recordedBy"
      :locked="details.locked"
      :edit-locked="details.editLocked"
      :unsynced="tagOf(details.entry)"
      :sync-text="details.syncText"
      :hidden="hidden"
      :removing="details.removing"
      :failure="details.failure"
      @close="details.close()"
      @edit="details.edit()"
      @retry="details.retry()"
      @remove="details.remove()"
    />
  </OraOverlay>
</template>
