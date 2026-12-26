import { useOutboxStore } from '@/features/transaction/presentation/stores/outbox'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'

/**
 * Sends what was recorded without a connection from whichever screen the user is on. The outbox follows
 * the session and the connection itself; a phone also stops timers in the background, so coming back to
 * the app is a reason to try. Returns the function that stops.
 */
export function wireOutbox(): () => void {
  // It is what the outbox sends through.
  useTransactionsStore()
  const outbox = useOutboxStore()
  const onVisible = () => {
    if (document.visibilityState === 'visible') void outbox.sync()
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => document.removeEventListener('visibilitychange', onVisible)
}
