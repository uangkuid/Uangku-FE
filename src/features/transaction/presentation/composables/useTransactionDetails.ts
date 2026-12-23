import { computed, reactive, ref, watch } from 'vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useTransactionsStore } from '../stores/transactions'
import { transactionErrorCopy } from '../transactionErrorCopy'

/**
 * The details a screen opens over one of the user's transactions, from which it can be changed or
 * deleted. `TransactionDetails` draws them.
 */
export function useTransactionDetails() {
  const transactions = useTransactionsStore()
  const transactionForm = useTransactionFormStore()
  /** The id of the transaction whose details are open. */
  const overlay = useOverlay<string>()
  const entry = computed(() =>
    overlay.isOpen && overlay.payload ? transactions.find(overlay.payload) : undefined,
  )
  // It was deleted, here or on another device.
  watch(
    () => overlay.isOpen && !entry.value,
    (gone) => gone && overlay.close(),
  )

  const removing = ref(false)
  /** Why the last deletion failed. */
  const failure = ref('')

  function open(id: string) {
    failure.value = ''
    overlay.open(id)
  }

  /** The form takes the details' place. */
  function edit() {
    const id = overlay.payload
    overlay.close()
    transactionForm.open(id)
  }

  async function remove() {
    const id = overlay.payload
    const transaction = id && transactions.get(id)
    if (!transaction || removing.value) return
    removing.value = true
    failure.value = ''
    try {
      await transactions.remove(transaction)
    } catch (error) {
      // Another one's details may be open by now.
      if (overlay.payload === id) {
        failure.value = transactionErrorCopy(error, 'delete the transaction')
      }
    } finally {
      removing.value = false
    }
  }

  return reactive({ entry, removing, failure, open, close: () => overlay.close(), edit, remove })
}
