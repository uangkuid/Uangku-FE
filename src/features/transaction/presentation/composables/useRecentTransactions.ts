import { computed, reactive, watch } from 'vue'
import { dateParts, type IsoDate } from '@/core/common/date'
import { useTransactionsStore, type ScopeStatus, type Source } from '../stores/transactions'
import { onePerTransfer, type TransactionEntry } from '../transactionEntry'

/**
 * The user's latest transactions, at most `count`, of those that `matches` lets through. It reads this
 * year, and the one before while this one has too few to fill the list. The status is that of `sources`:
 * a list of one wallet need not wait for the others'.
 */
export function useRecentTransactions(
  today: () => IsoDate,
  count: number,
  matches: (entry: TransactionEntry) => boolean = () => true,
  sources?: () => Source[],
) {
  const transactions = useTransactionsStore()

  const year = computed(() => dateParts(today()).year)
  const matching = computed(() => onePerTransfer(transactions.entries.filter(matches)))
  const yearStatus = computed(() => transactions.statusOf([year.value], sources?.()))
  const tooFew = computed(
    () =>
      yearStatus.value === 'ready' &&
      matching.value.filter((entry) => dateParts(entry.date).year === year.value).length < count,
  )
  const scopes = computed(() => (tooFew.value ? [year.value, year.value - 1] : [year.value]))
  watch(scopes, (wanted) => void transactions.load(wanted), { immediate: true })

  /** The latest of those years; another screen may have read others. */
  const entries = computed(() =>
    matching.value
      .filter((entry) => scopes.value.includes(dateParts(entry.date).year))
      .slice(0, count),
  )
  const scopesStatus = computed(() => transactions.statusOf(scopes.value, sources?.()))
  const status = computed<ScopeStatus>(() =>
    yearStatus.value === 'ready' && entries.value.length ? 'ready' : scopesStatus.value,
  )
  /** Last year's, which would fill up the list, could not be read. */
  const incomplete = computed(() => status.value === 'ready' && scopesStatus.value === 'error')

  return reactive({
    entries,
    status,
    incomplete,
    /** This year's alone, which has the current month. */
    yearStatus,
    retry: () => transactions.load(scopes.value),
  })
}
