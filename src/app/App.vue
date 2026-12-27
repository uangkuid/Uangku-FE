<script setup lang="ts">
import { onUnmounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import AccountSheet from '@/features/auth/presentation/components/AccountSheet.vue'
import PinUnlockOfferSheet from '@/features/auth/presentation/components/PinUnlockOfferSheet.vue'
import { usePinUnlockOfferStore } from '@/features/auth/presentation/stores/pinUnlockOffer'
import NewTransactionSheet from '@/features/transaction/presentation/components/NewTransactionSheet.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useAccountSheetStore } from '@/core/layout/accountSheet'
import { useThemeStore } from '@/core/layout/theme'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { watchConnection } from '@/core/network/watchConnection'
import { useSessionStore } from '@/core/session/sessionStore'
import { usePendingFamilyKit } from '@/features/family/presentation/composables/usePendingFamilyKit'
import AppNotices from './AppNotices.vue'
import { wireOfflineCache } from './offlineCacheWiring'
import { wireOutbox } from './outboxWiring'
import { wireSession } from './sessionWiring'

const overlays = useOverlayStore()
const transactionForm = useTransactionFormStore()
const accountSheet = useAccountSheetStore()
const pinUnlockOffer = usePinUnlockOfferStore()
const session = useSessionStore()
// Made here so that every screen follows a theme changed in another tab.
useThemeStore()

onUnmounted(wireOfflineCache())
onUnmounted(wireOutbox())
onUnmounted(wireSession(useRouter()))
onUnmounted(watchConnection())
usePendingFamilyKit()
</script>

<template>
  <!-- The first screen waits until the server says whether this browser still has a session. -->
  <div
    v-if="session.status === 'unknown'"
    class="flex min-h-dvh items-center justify-center bg-surface"
  >
    <OraLoadingIndicator label="Opening Orata" />
  </div>
  <!-- While an overlay is open, the page behind it takes no focus or clicks. -->
  <div v-else :inert="overlays.isOpen || undefined">
    <AppNotices />
    <RouterView />
  </div>
  <OraOverlay>
    <NewTransactionSheet
      v-if="transactionForm.isOpen"
      :edit-id="transactionForm.editId"
      :wallet-id="transactionForm.walletId"
      @close="transactionForm.close()"
    />
  </OraOverlay>
  <OraOverlay>
    <AccountSheet v-if="accountSheet.isOpen" @close="accountSheet.close()" />
  </OraOverlay>
  <OraOverlay>
    <PinUnlockOfferSheet v-if="pinUnlockOffer.isOpen" />
  </OraOverlay>
</template>
