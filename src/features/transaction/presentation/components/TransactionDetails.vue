<script setup lang="ts">
import { computed } from 'vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import type { useTransactionDetails } from '../composables/useTransactionDetails'
import TransactionDetailSheet from './TransactionDetailSheet.vue'

const props = defineProps<{
  details: ReturnType<typeof useTransactionDetails>
  /** The screen hides its amounts. */
  hidden?: boolean
}>()

const session = useSessionStore()
const family = useFamilyStore()
/** Only in a family wallet is it someone else's too. */
const recordedBy = computed(() => {
  const entry = props.details.entry
  if (!entry?.family) return undefined
  if (entry.recordedBy === session.user?.id) return 'You'
  const member = family.members.find(({ userId }) => userId === entry.recordedBy)
  // Someone missing here left, or joined since the members were read.
  return member ? sealedNameText(member.name, 'Family member') : 'Family member'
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
      :hidden="hidden"
      :removing="details.removing"
      :failure="details.failure"
      @close="details.close()"
      @edit="details.edit()"
      @remove="details.remove()"
    />
  </OraOverlay>
</template>
