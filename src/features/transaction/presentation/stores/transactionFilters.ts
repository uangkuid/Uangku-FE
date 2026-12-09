import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import type { LedgerEntry } from '@/features/transaction/data/prototype/transactions'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { formatShortDate, type IsoDate } from '@/core/common/date'

export type FilterType = 'income' | 'expense' | 'transfer'

export interface TransactionFilters {
  from?: IsoDate
  /** Absent for a single day, or while the range is being picked. */
  to?: IsoDate
  types: FilterType[]
  wallets: string[]
  /** Names, which is all the prototype's transactions know of their category. */
  categories: string[]
}

export type FilterGroup = 'date' | 'types' | 'wallets' | 'categories'

export const filterTypes: { value: FilterType; label: string }[] = [
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expense' },
  { value: 'transfer', label: 'Transfer' },
]

export function noFilters(): TransactionFilters {
  return { types: [], wallets: [], categories: [] }
}

/** Selecting nothing, or everything, leaves that group unrestricted. */
function narrows(selected: string[], total: number) {
  return selected.length > 0 && selected.length < total
}

export function formatDateRange({ from, to }: TransactionFilters) {
  if (!from) return ''
  return to ? `${formatShortDate(from)} – ${formatShortDate(to)}` : formatShortDate(from)
}

/**
 * Names the selection of one group; empty when none of the options is selected. `total` is how many
 * make "everything", when that is not every option.
 */
export function describeSelection<Value extends string>(
  selected: Value[],
  options: { value: Value; label: string }[],
  total = options.length,
) {
  const chosen = options.filter((option) => selected.includes(option.value))
  if (!chosen.length) return ''
  if (chosen.length === total) return 'All selected'
  if (chosen.length > 2) return `${chosen.length} selected`
  return chosen.map((option) => option.label).join(', ')
}

/** The filters in force, and the search text shared by the transaction screens. */
export const useTransactionFiltersStore = defineStore('transactionFilters', () => {
  const wallets = useWalletsStore()
  const applied = ref(noFilters())
  const search = ref('')

  /**
   * The user's wallets from the backend. The prototype's transactions name their wallet, so a wallet
   * matches by name; one that does not open has no name to match.
   */
  const walletOptions = computed(() =>
    wallets.list
      .filter((wallet) => !wallet.unreadable)
      .map((wallet) => ({
        value: wallet.name,
        label: wallet.name,
        family: wallet.family,
        sleeping: wallet.sleeping,
      })),
  )

  const categories = useCategoriesStore()
  const listedNames = computed(() => new Set(categories.list.map((category) => category.name)))
  /**
   * One option per name: income and expense can both have a category of that name. The names in
   * force, and any in `selected`, stay options when the list no longer has them, so that they can
   * be seen and unticked.
   */
  function categoryOptionsFor(selected: string[]) {
    const names = new Set([...listedNames.value, ...applied.value.categories, ...selected])
    return [...names].map((name) => ({ value: name, label: name }))
  }
  const categoryOptions = computed(() => categoryOptionsFor([]))
  /**
   * How many names make "everything" for this selection: all the listed ones. A selection with a
   * name the list no longer has is never everything, so it stays in force.
   */
  function categoryTotal(selected: string[]) {
    const listed = selected.every((name) => listedNames.value.has(name))
    return listed ? listedNames.value.size : Infinity
  }

  /** One entry per group that narrows the list, for the chips of the result screen. */
  const chips = computed(() => {
    const { types } = applied.value
    const total = categoryTotal(applied.value.categories)
    const groups: { group: FilterGroup; label: string; name: string }[] = [
      { group: 'date', name: 'date', label: formatDateRange(applied.value) },
      {
        group: 'types',
        name: 'type',
        label: narrows(types, filterTypes.length) ? describeSelection(types, filterTypes) : '',
      },
      {
        group: 'wallets',
        name: 'wallet',
        label: narrows(applied.value.wallets, walletOptions.value.length)
          ? describeSelection(applied.value.wallets, walletOptions.value)
          : '',
      },
      {
        group: 'categories',
        name: 'category',
        label: narrows(applied.value.categories, total)
          ? describeSelection(applied.value.categories, categoryOptions.value, total)
          : '',
      },
    ]
    return groups.filter((chip) => chip.label)
  })

  function matchesSearch(entry: LedgerEntry) {
    const query = search.value.trim().toLowerCase()
    if (!query) return true
    return `${entry.categoryName} ${entry.notes} ${entry.wallet}`.toLowerCase().includes(query)
  }

  function matches(entry: LedgerEntry) {
    const { from, to, types, categories } = applied.value
    const active = new Set(chips.value.map((chip) => chip.group))
    if (from && (entry.date < from || entry.date > (to ?? from))) return false
    if (active.has('types') && !types.includes(entry.amount < 0 ? 'expense' : 'income')) {
      return false
    }
    if (active.has('wallets') && !applied.value.wallets.includes(entry.wallet)) return false
    if (active.has('categories') && !categories.includes(entry.categoryName)) return false
    return matchesSearch(entry)
  }

  function apply(filters: TransactionFilters) {
    applied.value = filters
  }

  function remove(group: FilterGroup) {
    const next = { ...applied.value }
    if (group === 'date') {
      delete next.from
      delete next.to
    } else {
      next[group] = []
    }
    applied.value = next
  }

  function clear() {
    applied.value = noFilters()
  }

  return {
    applied,
    search,
    walletOptions,
    categoryOptions,
    categoryOptionsFor,
    categoryTotal,
    chips,
    matches,
    matchesSearch,
    apply,
    remove,
    clear,
  }
})
