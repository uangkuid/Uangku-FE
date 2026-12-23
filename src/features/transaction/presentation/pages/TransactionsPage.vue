<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import IconFilter from '@/core/designsystem/icons/IconFilter.vue'
import OraPageHeader from '@/core/layout/OraPageHeader.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import FilteredTransactions from '@/features/transaction/presentation/components/FilteredTransactions.vue'
import TransactionCalendar from '@/features/transaction/presentation/components/TransactionCalendar.vue'
import TransactionDetailSheet from '@/features/transaction/presentation/components/TransactionDetailSheet.vue'
import TransactionFilterSheet from '@/features/transaction/presentation/components/TransactionFilterSheet.vue'
import TransactionRow from '@/features/transaction/presentation/components/TransactionRow.vue'
import TransactionTotals from '@/features/transaction/presentation/components/TransactionTotals.vue'
import OraBadge from '@/core/designsystem/badge/OraBadge.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraSearchField from '@/core/designsystem/search-field/OraSearchField.vue'
import { useListMotion } from '@/core/designsystem/shared/useListMotion'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { rowOf } from '@/features/transaction/presentation/transactionEntry'
import { transactionErrorCopy } from '@/features/transaction/presentation/transactionErrorCopy'
import {
  useTransactionFiltersStore,
  type TransactionFilters,
} from '@/features/transaction/presentation/stores/transactionFilters'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import {
  scopesOf,
  useTransactionsStore,
} from '@/features/transaction/presentation/stores/transactions'
import {
  dateParts,
  formatDayMonth,
  formatRelativeDay,
  FULL_MONTH_NAMES,
  today as deviceToday,
  type IsoDate,
} from '@/core/common/date'
import { formatSignedRupiah } from '@/core/common/rupiah'

const today = deviceToday()
const transactions = useTransactionsStore()
// They name the transactions' wallets and draw their categories.
void useWalletsStore().load()
void useCategoriesStore().load()
const filters = useTransactionFiltersStore()
const transactionForm = useTransactionFormStore()
/** The id of the transaction whose details are open. */
const detail = useOverlay<string>()
const detailEntry = computed(() =>
  detail.isOpen && detail.payload ? transactions.find(detail.payload) : undefined,
)
// It was deleted, here or on another device.
watch(
  () => detail.isOpen && !detailEntry.value,
  (gone) => gone && detail.close(),
)
const filter = useOverlay()

/** While filters are in force, their results take the calendar's place. */
const filtering = computed(() => filters.chips.length > 0)
/** The matches, the latest first. */
const results = computed(() => transactions.entries.filter(filters.matches))

const filterButton = useTemplateRef('filterButton')

// Clearing the filters removes the control that did it, so focus moves to the filter button.
watch(filtering, async (on) => {
  if (on) return
  await nextTick()
  if (document.activeElement === document.body) filterButton.value?.$el.focus()
})

function search(chosen: TransactionFilters) {
  filters.apply(chosen)
  filter.close()
}

/** The form takes the detail sheet's place. */
function edit() {
  const id = detail.payload
  detail.close()
  transactionForm.open(id)
}

const removing = ref(false)
/** Why the last deletion failed. */
const failure = ref('')

function openDetail(id: string) {
  failure.value = ''
  detail.open(id)
}

async function remove() {
  const id = detail.payload
  const transaction = id && transactions.get(id)
  if (!transaction || removing.value) return
  removing.value = true
  failure.value = ''
  try {
    await transactions.remove(transaction)
  } catch (error) {
    // Another one's details may be open by now.
    if (detail.payload === id) failure.value = transactionErrorCopy(error, 'delete the transaction')
  } finally {
    removing.value = false
  }
}

const year = ref(dateParts(today).year)
const month = ref(dateParts(today).month)
/** The screen opens on today's transactions. */
const day = ref<IsoDate | undefined>(today)

watch(year, () => (day.value = undefined))

/** What the screen needs read: the year on show, or the filters' dates. */
const scopes = computed(() =>
  filtering.value ? scopesOf(filters.applied.from, filters.applied.to) : [year.value],
)
watch(scopes, (wanted) => void transactions.load(wanted), { immediate: true })
const status = computed(() => transactions.statusOf(scopes.value))

const overline = computed(() => {
  const count = filtering.value ? results.value.length : inMonth.value.length
  const shown = filtering.value ? 'Filtered' : `${monthName.value} ${year.value}`
  if (status.value !== 'ready') return shown
  return `${shown} · ${count} ${count === 1 ? 'transaction' : 'transactions'}`
})

const monthName = computed(() => FULL_MONTH_NAMES[month.value]!)
const inMonth = computed(() => {
  const prefix = `${year.value}-${String(month.value + 1).padStart(2, '0')}`
  return transactions.entries.filter((entry) => entry.date.startsWith(prefix))
})
const listed = computed(() =>
  inMonth.value.filter(
    (entry) => (!day.value || entry.date === day.value) && filters.matchesSearch(entry),
  ),
)

/** The listed transactions by day, the latest day first. */
const groups = computed(() => {
  const dates = [...new Set(listed.value.map((entry) => entry.date))].sort().reverse()
  return dates.map((date) => {
    const entries = listed.value.filter((entry) => entry.date === date)
    return {
      date,
      label: formatRelativeDay(date, today),
      // One that did not open has no known amount, and so neither has its day.
      total: entries.some((entry) => entry.unreadable)
        ? null
        : entries.reduce((sum, entry) => sum + entry.amount, 0),
      entries,
    }
  })
})

const list = useTemplateRef('list')
useListMotion(() => list.value, groups)

const emptyText = computed(() => {
  if (!inMonth.value.length) return `No transactions in ${monthName.value} yet.`
  const query = filters.search.trim()
  return query ? `Nothing matches “${query}”.` : 'No transactions on this day.'
})
</script>

<template>
  <OraPageShell>
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:pt-3 max-sm:pb-24 sm:px-10">
      <div class="mx-auto flex max-w-310 flex-col gap-5 max-sm:gap-4">
        <OraPageHeader :overline="overline" title="Transactions">
          <TransactionTotals v-if="status === 'ready'" :entries="filtering ? results : inMonth" />
        </OraPageHeader>

        <div class="flex items-center gap-2.5">
          <OraSearchField
            v-model="filters.search"
            class="min-w-0 flex-1"
            label="Search transactions"
            placeholder="Search"
          />
          <OraIconButton
            ref="filterButton"
            :label="filtering ? `Filter, ${filters.chips.length} active` : 'Filter'"
            size="m"
            :class="
              filtering
                ? 'bg-secondary-container text-on-secondary-container!'
                : 'bg-surface-container-high text-on-surface!'
            "
            aria-haspopup="dialog"
            @click="filter.open()"
          >
            <IconFilter />
            <OraBadge
              v-if="filtering"
              :label="filters.chips.length"
              class="absolute top-1 right-1 h-5! min-w-5! bg-primary! text-on-primary!"
            />
          </OraIconButton>
        </div>

        <div
          v-if="filtering && status !== 'ready'"
          class="flex min-h-60 flex-col items-center justify-center gap-3 rounded-card bg-surface-container-low p-7"
        >
          <template v-if="status === 'error'">
            <span role="alert" class="text-body-medium text-on-surface-variant">
              Couldn't load your transactions
            </span>
            <OraButton variant="tonal" @click="transactions.load(scopes)">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading transactions" />
        </div>
        <FilteredTransactions
          v-else-if="filtering"
          :entries="results"
          :selected-id="detailEntry?.id"
          @open="openDetail($event.id)"
          @edit-filters="filter.open()"
        />

        <div v-else class="flex flex-wrap items-start gap-6">
          <TransactionCalendar
            v-model:year="year"
            v-model:month="month"
            v-model:day="day"
            class="max-w-115 flex-[1_1_340px] split:sticky split:top-6"
            :years="transactions.years"
            :today="today"
            :entries="transactions.entries"
          />

          <section
            ref="list"
            aria-label="Transaction list"
            class="relative flex min-w-0 flex-[2_1_400px] flex-col gap-4.5 rounded-card bg-surface-container-low px-3.5 pt-5 pb-3.5 max-sm:px-2"
          >
            <div
              v-if="day"
              data-motion-key="day-filter"
              class="flex flex-wrap items-center justify-between gap-3 px-2.5 max-sm:order-last"
            >
              <span class="text-body-small text-on-surface-variant">
                Showing {{ formatDayMonth(day) }} only
              </span>
              <OraButton
                variant="tonal"
                class="max-sm:bg-transparent! max-sm:text-primary!"
                @click="day = undefined"
              >
                Show all {{ monthName }}
              </OraButton>
            </div>

            <div
              v-for="group in groups"
              :key="group.date"
              :data-motion-key="group.date"
              class="flex flex-col gap-2"
            >
              <div class="flex items-center justify-between gap-3 px-2.5">
                <h2 class="text-title-medium font-semibold">{{ group.label }}</h2>
                <span
                  v-if="group.total !== null"
                  class="inline-flex h-6 items-center rounded-full px-2.5 text-label-medium font-semibold tabular-nums"
                  :class="
                    group.total >= 0
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-error-container text-on-error-container'
                  "
                >
                  {{ formatSignedRupiah(group.total) }}
                </span>
              </div>
              <OraList>
                <TransactionRow
                  v-for="entry in group.entries"
                  :key="entry.id"
                  v-bind="rowOf(entry)"
                  :data-motion-key="entry.id"
                  :selected="detailEntry?.id === entry.id"
                  @click="openDetail(entry.id)"
                />
              </OraList>
            </div>

            <div
              v-if="status !== 'ready'"
              data-motion-key="status"
              class="flex min-h-30 flex-col items-center justify-center gap-3 rounded-list-outer bg-surface-container-lowest p-7"
            >
              <template v-if="status === 'error'">
                <span role="alert" class="text-body-medium text-on-surface-variant">
                  Couldn't load your transactions
                </span>
                <OraButton variant="tonal" @click="transactions.load(scopes)">Retry</OraButton>
              </template>
              <OraLoadingIndicator v-else label="Loading transactions" />
            </div>
            <p
              v-else-if="!groups.length"
              data-motion-key="empty"
              class="rounded-list-outer bg-surface-container-lowest p-7 text-center text-body-medium text-on-surface-variant"
            >
              {{ emptyText }}
            </p>
          </section>
        </div>
      </div>
    </main>
  </OraPageShell>

  <OraOverlay>
    <TransactionDetailSheet
      v-if="detailEntry"
      :key="detailEntry.id"
      :entry="detailEntry"
      :unreadable="detailEntry.unreadable"
      :removing="removing"
      :failure="failure"
      @close="detail.close()"
      @edit="edit"
      @remove="remove"
    />
  </OraOverlay>
  <OraOverlay>
    <TransactionFilterSheet v-if="filter.isOpen" @close="filter.close()" @search="search" />
  </OraOverlay>
</template>
