<script setup lang="ts">
import { RouterView } from 'vue-router'
import NewTransactionSheet from '@/features/transaction/presentation/components/NewTransactionSheet.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useTransactionFormStore } from '@/core/layout/transactionForm'

const overlays = useOverlayStore()
const transactionForm = useTransactionFormStore()
</script>

<template>
  <!-- While an overlay is open, the page behind it takes no focus or clicks. -->
  <div :inert="overlays.isOpen || undefined">
    <RouterView />
  </div>
  <OraOverlay>
    <NewTransactionSheet v-if="transactionForm.isOpen" @close="transactionForm.close()" />
  </OraOverlay>
</template>
