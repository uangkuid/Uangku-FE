import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'

/** The transaction form over the current screen, for a new one or a change. App.vue renders it. */
export const useTransactionFormStore = defineStore('transactionForm', () => {
  /** The form is waiting for an answer, which has to be seen: Back leaves it open. */
  const saving = ref(false)
  const overlay = useOverlay<{ editId?: string; walletId?: string }>(() => saving.value)
  const isOpen = computed(() => overlay.isOpen)

  /** The id of the transaction being changed; none for a new one. */
  const editId = computed(() => overlay.payload?.editId)

  /** The wallet whose page is on screen, if any. That page sets it. */
  const currentWallet = ref<string>()
  /** The wallet a new transaction starts with: the one on screen when the form opened. */
  const walletId = computed(() => overlay.payload?.walletId)

  return {
    isOpen,
    editId,
    currentWallet,
    walletId,
    saving,
    open: (id?: string) => overlay.open({ editId: id, walletId: currentWallet.value }),
    close: () => overlay.close(),
  }
})
