import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import type { TransactionKind } from '@/features/transaction/domain/model/UserTransaction'
import type { TransactionEntry } from '@/features/transaction/presentation/transactionEntry'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { formatShortDate, type IsoDate } from '@/core/common/date'

export type FilterType = TransactionKind

export interface TransactionFilters {
  from?: IsoDate
  /** Absent for a single day, or while the range is being picked. */
  to?: IsoDate
  types: FilterType[]
  /** Ids. */
  wallets: string[]
  /** Names: income and expense can both have a category of that name. */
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

  /** The user's wallets; one that does not open has no name to choose it by. */
  const walletOptions = computed(() =>
    wallets.list
      .filter((wallet) => !wallet.unreadable)
      .map((wallet) => ({
        value: wallet.id,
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
    // The only wallet there is counts as chosen, not as everything: its page links here with it.
    const walletTotal = walletOptions.value.length === 1 ? Infinity : walletOptions.value.length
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
        label: narrows(applied.value.wallets, walletTotal)
          ? describeSelection(applied.value.wallets, walletOptions.value, walletTotal)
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

  function matchesSearch(entry: TransactionEntry) {
    const query = search.value.trim().toLowerCase()
    if (!query) return true
    const { transfer } = entry
    const wallets = transfer ? [transfer.from.wallet, transfer.to.wallet] : [entry.wallet]
    return [entry.categoryName, entry.subCategoryName, entry.notes, ...wallets]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query)
  }

  function matches(entry: TransactionEntry) {
    const { from, to, types, categories } = applied.value
    const active = new Set(chips.value.map((chip) => chip.group))
    if (from && (entry.date < from || entry.date > (to ?? from))) return false
    const kind = entry.transfer ? 'transfer' : entry.type
    if (active.has('types') && (!kind || !types.includes(kind))) return false
    if (active.has('wallets') && !applied.value.wallets.includes(entry.walletId)) return false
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
