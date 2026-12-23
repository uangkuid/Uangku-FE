<script setup lang="ts">
import { onUnmounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import AccountSheet from '@/features/auth/presentation/components/AccountSheet.vue'
import TransactionDetailSheet from '@/features/transaction/presentation/components/TransactionDetailSheet.vue'
import NewTransactionSheet from '@/features/transaction/presentation/components/NewTransactionSheet.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useAccountSheetStore } from '@/core/layout/accountSheet'
import { useTransactionDetailStore } from '@/core/layout/transactionDetail'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'
import { useSessionStore } from '@/core/session/sessionStore'
import { usePendingFamilyKit } from '@/features/family/presentation/composables/usePendingFamilyKit'
import { wireSession } from './sessionWiring'

const overlays = useOverlayStore()
const transactionForm = useTransactionFormStore()
const accountSheet = useAccountSheetStore()
const transactionDetail = useTransactionDetailStore()
const transactions = useTransactionsStore()

/** The form takes the detail sheet's place. */
function editDetail() {
  transactionDetail.close()
  transactionForm.open()
}

function removeDetail() {
  if (transactionDetail.entry) transactions.remove(transactionDetail.entry.id)
  transactionDetail.close()
}
const session = useSessionStore()

onUnmounted(wireSession(useRouter()))
usePendingFamilyKit()
</script>

<template>
  <!-- The first screen waits until the server says whether this browser still has a session. -->
  <div
    v-if="session.status === 'unknown'"
    class="flex min-h-dvh items-center justify-center bg-surface"
  >
    <OraLoadingIndicator label="Opening Uangku" />
  </div>
  <!-- While an overlay is open, the page behind it takes no focus or clicks. -->
  <div v-else :inert="overlays.isOpen || undefined">
    <RouterView />
  </div>
  <OraOverlay>
    <NewTransactionSheet v-if="transactionForm.isOpen" @close="transactionForm.close()" />
  </OraOverlay>
  <OraOverlay>
    <TransactionDetailSheet
      v-if="transactionDetail.isOpen && transactionDetail.entry"
      :entry="transactionDetail.entry"
      @close="transactionDetail.close()"
      @edit="editDetail"
      @remove="removeDetail"
    />
  </OraOverlay>
  <OraOverlay>
    <AccountSheet v-if="accountSheet.isOpen" @close="accountSheet.close()" />
  </OraOverlay>
</template>
