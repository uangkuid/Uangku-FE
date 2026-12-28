import { computed, reactive, ref, watch } from 'vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { QUEUE_FAILURE_COPY } from '../queuedRows'
import { useOutboxStore } from '../stores/outbox'
import { useTransactionsStore } from '../stores/transactions'
import { transactionErrorCopy } from '../transactionErrorCopy'

const UNANSWERED =
  "It was sent, and the answer is still to come. You can change it once it's synced."

/**
 * The details a screen opens over one of the user's transactions, from which it can be changed or
 * deleted. `TransactionDetails` draws them.
 */
export function useTransactionDetails() {
  const transactions = useTransactionsStore()
  const transactionForm = useTransactionFormStore()
  const outbox = useOutboxStore()
  const copies = useSavedCopiesStore()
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

  /** What the outbox has of it, while only this device does. */
  const queued = computed(() =>
    entry.value?.unsynced ? transactions.queuedOf(entry.value.id) : undefined,
  )
  /** Where it stands on its way to the backend; empty once that has it. */
  const syncText = computed(() => {
    if (!queued.value) return ''
    const { state, reason } = queued.value
    if (state === 'failed') return QUEUE_FAILURE_COPY[reason ?? 'unknown']
    return copies.reachable
      ? 'It’s saved on this device and will sync shortly.'
      : 'It’s saved on this device. It syncs when you’re back online.'
  })

  /** It was sent, and no answer came as soon as it should have. */
  const isUnanswered = computed(() => !!queued.value?.attempted && !outbox.isQuiet(queued.value))
  /** Why it cannot be changed here, though it can be deleted. */
  const editLocked = computed(() => (isUnanswered.value ? UNANSWERED : ''))

  /** Why it can be neither changed nor deleted here; of a transfer, both sides have to be. */
  const locked = computed(() => {
    if (queued.value) {
      // Deleting waits for the answer, which only comes with a connection.
      return isUnanswered.value && !copies.reachable && !removing.value ? UNANSWERED : ''
    }
    if (entry.value && !copies.reachable && outbox.canKeep()) {
      return 'Reconnect to change or delete this transaction.'
    }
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

  /** Sends one that could not be synced again. */
  function retry() {
    if (queued.value) void outbox.retry(queued.value.id)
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
    editLocked,
    syncText,
    removing,
    failure,
    open,
    close: () => overlay.close(),
    edit,
    retry,
    remove,
  })
}
