import { computed, reactive, watch } from 'vue'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import type { IsoDate } from '@/core/common/date'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import { reconcile, type Reconciliation } from '../../domain/balances'
import { buildLedger, type Book, type LedgerWallet } from '../../domain/buildLedger'
import { walletAccountId } from '../../domain/model/Account'

function toLedgerWallet(wallet: WalletAccount): LedgerWallet {
  const { id, name, balance, family, unreadable, startingBalance, createdAt } = wallet
  return {
    id,
    name,
    family,
    balance: unreadable ? null : balance,
    startingBalance: startingBalance ?? null,
    createdAt: createdAt ?? '',
  }
}

/**
 * The ledger of one book, worked out from everything the user recorded: opening all of it can take a
 * while (`progress`). A book waits for, and fails with, its own wallets and transactions only.
 */
export function useLedger(book: () => Book) {
  const wallets = useWalletsStore()
  const transactions = useTransactionsStore()
  const copies = useSavedCopiesStore()

  function load() {
    void wallets.load()
    void transactions.load(['all'])
  }

  // Other members write there too, so what was read before may be behind.
  const known = transactions.statusOf(['all'], ['family']) === 'ready'
  void wallets.refreshFamily()
  if (known) void transactions.refreshFamily()
  load()

  const status = computed<'loading' | 'ready' | 'error'>(() => {
    const own = book() === 'family' ? wallets.familyStatus : wallets.status
    const read = transactions.statusOf(['all'], [book()])
    if (own === 'error' || read === 'error') return 'error'
    // The family was unlocked since, and its transactions are on their way.
    const behind = book() === 'family' && transactions.lacksFamily('all')
    return own === 'ready' && read === 'ready' && !behind ? 'ready' : 'loading'
  })

  const ledger = computed(() =>
    status.value === 'ready'
      ? buildLedger({
          book: book(),
          wallets: wallets.list.map(toLedgerWallet),
          transactions: transactions.all,
        })
      : null,
  )

  /** Per wallet, whether its entries add up; without those whose balance is in doubt itself. */
  const checks = computed(() => {
    const found = new Map<string, Reconciliation>()
    if (!ledger.value || transactions.outOfDate || copies.since !== null) return found
    const certain = wallets.list.filter(({ unsynced }) => !unsynced?.unsure)
    for (const check of reconcile(ledger.value, certain.map(toLedgerWallet))) {
      if (check.difference !== null) found.set(check.walletId, check)
    }
    return found
  })

  /** Whether every wallet of the book has a check: without one nothing is known to agree. */
  const allChecked = computed(() => {
    const checked = new Set([...checks.value.keys()].map(walletAccountId))
    return [...(ledger.value?.accounts.values() ?? [])].every(
      ({ id, type }) => type !== 'asset' || checked.has(id),
    )
  })

  // A balance read before another device recorded something is behind the transactions: ask once more.
  const asked = new Set<string>()
  watch(
    checks,
    (now) => {
      for (const { walletId, difference, unposted, openingMissing } of now.values()) {
        if (!difference || unposted || openingMissing || asked.has(walletId)) continue
        asked.add(walletId)
        void wallets.refreshBalance(walletId).catch(() => undefined)
      }
    },
    { immediate: true },
  )

  return reactive({
    status,
    ledger,
    checks,
    allChecked,
    /** The names shown for the book's wallets whose balance did not open. */
    unreadable: computed(() =>
      wallets.list
        .filter(({ family, unreadable }) => unreadable && family === (book() === 'family'))
        .map(({ name }) => name),
    ),
    progress: computed(() => transactions.progressOf(['all'], [book()])),
    /** Of the last entry, which may be dated ahead. */
    lastDate: computed<IsoDate | undefined>(() => {
      const entries = ledger.value?.entries ?? []
      return entries[entries.length - 1]?.date
    }),
    load,
  })
}
