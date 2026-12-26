<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import IconFilter from '@/core/designsystem/icons/IconFilter.vue'
import OraPageHeader from '@/core/layout/OraPageHeader.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import FilteredTransactions from '@/features/transaction/presentation/components/FilteredTransactions.vue'
import TransactionCalendar from '@/features/transaction/presentation/components/TransactionCalendar.vue'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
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
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import {
  counted,
  onePerTransfer,
  rowOf,
} from '@/features/transaction/presentation/transactionEntry'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import {
  useTransactionFiltersStore,
  type TransactionFilters,
} from '@/features/transaction/presentation/stores/transactionFilters'
import {
  scopesOf,
  useTransactionsStore,
} from '@/features/transaction/presentation/stores/transactions'
import {
  dateParts,
  formatDayMonth,
  formatRelativeDay,
  monthPeriod,
  FULL_MONTH_NAMES,
  shiftMonthPeriod,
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
const details = useTransactionDetails()
const filter = useOverlay()

/** While filters are in force, their results take the calendar's place. */
const filtering = computed(() => filters.chips.length > 0)
/** The matches, the latest first. */
const results = computed(() => onePerTransfer(transactions.entries.filter(filters.matches)))

/** All of them, for the calendar and the list under it. */
const entries = computed(() => onePerTransfer(transactions.entries))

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

const year = ref(dateParts(today).year)
const month = ref(dateParts(today).month)
/** The screen opens on today's transactions. */
const day = ref<IsoDate | undefined>(today)

watch(year, () => (day.value = undefined))

// A month starts on the day the user is paid. The list and its totals are of one such month.
const months = useIncomeDayStore()
void months.load()
/** The month on show: the calendar's, counted from the one today is in, whatever day is picked. */
const period = computed(() => {
  const now = dateParts(today)
  const turned = (year.value - now.year) * 12 + month.value - now.month
  return shiftMonthPeriod(monthPeriod(today, months.startDay), turned, months.startDay)
})

/** What the screen needs read: the year on show and the month's, or the filters' dates. */
const scopes = computed(() => {
  if (filtering.value) return scopesOf(filters.applied.from, filters.applied.to)
  const { from, to } = period.value
  return [...new Set([year.value, dateParts(from).year, dateParts(to).year])]
})
watch(scopes, (wanted) => void transactions.load(wanted), { immediate: true })
/** Filtered results have their own dates, so they do not wait for the income day. */
const status = computed(() =>
  filtering.value || months.ready ? transactions.statusOf(scopes.value) : ('loading' as const),
)
/** Only the family's are missing: the personal ones show all the same. */
const familyFailed = computed(
  () => status.value === 'error' && transactions.statusOf(scopes.value, ['personal']) === 'ready',
)
const copies = useSavedCopiesStore()
const failedText = computed(() =>
  familyFailed.value
    ? "Couldn't load your family's transactions"
    : copies.missingText("Couldn't load your transactions"),
)

const overline = computed(() => {
  const count = filtering.value ? results.value.length : inMonth.value.length
  const shown = filtering.value ? 'Filtered' : `${monthName.value} ${year.value}`
  if (status.value !== 'ready') return shown
  return `${shown} · ${count} ${count === 1 ? 'transaction' : 'transactions'}`
})

const monthName = computed(() => FULL_MONTH_NAMES[month.value]!)
const inMonth = computed(() => {
  const { from, to } = period.value
  return entries.value.filter((entry) => entry.date >= from && entry.date <= to)
})
/** A picked day is listed as the calendar shows it, also when the month from payday leaves it out. */
const onShow = computed(() =>
  day.value ? entries.value.filter((entry) => entry.date === day.value) : inMonth.value,
)
const listed = computed(() => onShow.value.filter(filters.matchesSearch))

/** The listed transactions by day, the latest day first. */
const groups = computed(() => {
  const dates = [...new Set(listed.value.map((entry) => entry.date))].sort().reverse()
  return dates.map((date) => {
    const entries = listed.value.filter((entry) => entry.date === date)
    const totalled = counted(entries)
    return {
      date,
      label: formatRelativeDay(date, today),
      // One that did not open has no known amount, and so neither has its day. Nor has a day with
      // nothing but transfers.
      total:
        !totalled.length || totalled.some((entry) => entry.unreadable)
          ? null
          : totalled.reduce((sum, entry) => sum + entry.amount, 0),
      entries,
    }
  })
})

const list = useTemplateRef('list')
useListMotion(() => list.value, groups)

const emptyText = computed(() => {
  if (!inMonth.value.length && !onShow.value.length) {
    return `No transactions in ${monthName.value} yet.`
  }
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
              {{ failedText }}
            </span>
            <OraButton variant="tonal" @click="transactions.load(scopes)">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading transactions" />
        </div>
        <FilteredTransactions
          v-if="filtering && (status === 'ready' || familyFailed)"
          :entries="results"
          :selected-id="details.entry?.id"
          @open="details.open($event.id)"
          @edit-filters="filter.open()"
        />

        <div v-if="!filtering" class="flex flex-wrap items-start gap-6">
          <TransactionCalendar
            v-model:year="year"
            v-model:month="month"
            v-model:day="day"
            class="max-w-115 flex-[1_1_340px] split:sticky split:top-6"
            :years="transactions.years"
            :today="today"
            :entries="entries"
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
                  :selected="details.entry?.id === entry.id"
                  @click="details.open(entry.id)"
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
                  {{ failedText }}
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

  <TransactionDetails :details="details" />
  <OraOverlay>
    <TransactionFilterSheet v-if="filter.isOpen" @close="filter.close()" @search="search" />
  </OraOverlay>
</template>
