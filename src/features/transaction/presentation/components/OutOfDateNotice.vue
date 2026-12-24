<script setup lang="ts">
import OraButton from '@/core/designsystem/button/OraButton.vue'
import { useTransactionsStore } from '../stores/transactions'

const transactions = useTransactionsStore()
// Opening a screen that shows it is a try to settle it.
if (transactions.outOfDate) void transactions.reconcile()
</script>

<!-- Shown while a failed change leaves balances and transactions in doubt; Refresh reads them again. -->
<template>
  <div
    v-if="transactions.outOfDate"
    class="flex flex-wrap items-center gap-3 rounded-corner-xl bg-surface-container-high px-5 py-3"
  >
    <p role="alert" class="flex-1 text-body-medium">
      Your last change may not show here yet. Balances and transactions could be out of date.
    </p>
    <OraButton variant="tonal" size="s" @click="transactions.reconcile()">Refresh</OraButton>
  </div>
</template>
