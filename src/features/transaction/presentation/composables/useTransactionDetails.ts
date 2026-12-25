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

  /** Why a transfer can be neither changed nor deleted here: both of its sides have to. */
  const locked = computed(() => {
    const transfer = entry.value?.transfer
    if (!transfer || transactions.getTransfer(entry.value!.id)) return ''
    return transfer.counterpart
      ? "This transfer can't be changed here, because its other side isn't open on this device."
      : "This transfer can't be changed here, because you don't have access to the other wallet."
  })

  /** The deletions on their way, by id: other details can be opened meanwhile. */
  const pending = reactive(new Set<string>())
  const removing = computed(() => !!overlay.payload && pending.has(overlay.payload))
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
    if (!transaction || pending.has(id)) return
    pending.add(id)
    failure.value = ''
    const transfer = transactions.getTransfer(id)
    try {
      await (transfer ? transactions.removeTransfer(transfer) : transactions.remove(transaction))
    } catch (error) {
      // Another one's details may be open by now.
      if (overlay.payload === id) {
        failure.value = transfer
          ? transactionErrorCopy(error, 'delete the transfer', true)
          : transactionErrorCopy(error, 'delete the transaction')
      }
    } finally {
      pending.delete(id)
    }
  }

  return reactive({
    entry,
    locked,
    removing,
    failure,
    open,
    close: () => overlay.close(),
    edit,
    remove,
  })
}
