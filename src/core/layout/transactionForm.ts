import { computed } from 'vue'
import { defineStore } from 'pinia'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'

/** The transaction form over the current screen, for a new one or a change. App.vue renders it. */
export const useTransactionFormStore = defineStore('transactionForm', () => {
  const overlay = useOverlay<{ editId?: string }>()
  const isOpen = computed(() => overlay.isOpen)

  /** The id of the transaction being changed; none for a new one. */
  const editId = computed(() => overlay.payload?.editId)

  return {
    isOpen,
    editId,
    open: (id?: string) => overlay.open({ editId: id }),
    close: () => overlay.close(),
  }
})
