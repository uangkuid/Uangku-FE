import { walletErrorCopy } from '@/features/wallet/presentation/walletErrorCopy'
import { TransactionError, type TransactionFailure } from '../domain/TransactionError'

const COPY: Record<TransactionFailure, string> = {
  changed: 'This transaction was changed or deleted since you opened it. Close it and look again.',
  alreadySaved:
    'An earlier try was saved, before your last changes. Close this and edit it from the list.',
  busy: 'This wallet is being changed somewhere else. Try again in a moment.',
  tooLarge: 'This would make the wallet’s balance too large.',
  unverified:
    'Someone you haven’t verified changed this wallet last. Verify them in the Family page’s settings, then try again.',
  notKept: 'This device couldn’t save it, so nothing was recorded. Reconnect and try again.',
  syncing: 'This is being synced, or just was. Close it and look again in a moment.',
}

/** The same for a transfer, which any of its two wallets can hold up. */
const TRANSFER_COPY: Record<TransactionFailure, string> = {
  changed: 'This transfer was changed or deleted since you opened it. Close it and look again.',
  alreadySaved: COPY.alreadySaved,
  busy: 'One of these wallets is being changed somewhere else. Try again in a moment.',
  tooLarge: 'This would make a wallet’s balance too large.',
  unverified:
    'Someone you haven’t verified changed one of these wallets last. Verify them in the Family page’s settings, then try again.',
  notKept: COPY.notKept,
  syncing: COPY.syncing,
}

/** What the user reads when a transaction fails: our own words, never the server's message. */
export function transactionErrorCopy(
  error: unknown,
  whatFailed: string,
  isTransfer = false,
): string {
  if (error instanceof TransactionError) {
    return (isTransfer ? TRANSFER_COPY : COPY)[error.reason]
  }
  return walletErrorCopy(error, whatFailed)
}
