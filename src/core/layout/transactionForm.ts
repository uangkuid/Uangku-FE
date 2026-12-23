import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'

/** The transaction form over the current screen, for a new one or a change. App.vue renders it. */
export const useTransactionFormStore = defineStore('transactionForm', () => {
  /** The form is waiting for an answer, which has to be seen: Back leaves it open. */
  const saving = ref(false)
  const overlay = useOverlay<{ editId?: string }>(() => saving.value)
  const isOpen = computed(() => overlay.isOpen)

  /** The id of the transaction being changed; none for a new one. */
  const editId = computed(() => overlay.payload?.editId)

  return {
    isOpen,
    editId,
    saving,
    open: (id?: string) => overlay.open({ editId: id }),
    close: () => overlay.close(),
  }
})
