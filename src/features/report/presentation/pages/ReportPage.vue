<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import IconChevronLeft from '@/core/designsystem/icons/IconChevronLeft.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import BiggestExpenses from '@/features/report/presentation/components/BiggestExpenses.vue'
import MonthComparison from '@/features/report/presentation/components/MonthComparison.vue'
import ReportBreakdown, {
  type NamedRow,
} from '@/features/report/presentation/components/ReportBreakdown.vue'
import ReportSummary from '@/features/report/presentation/components/ReportSummary.vue'
import SmartInsight from '@/features/report/presentation/components/SmartInsight.vue'
import TrendChart from '@/features/report/presentation/components/TrendChart.vue'
import OraButtonGroup from '@/core/designsystem/button-group/OraButtonGroup.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { userInitials, type CategoryType } from '@/core/model'
import { toIso, type IsoDate } from '@/core/common/date'
import { formatCompact } from '@/core/common/rupiah'
import { useClock } from '@/core/common/useClock'
import { useSessionStore } from '@/core/session/sessionStore'
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useMemberNames } from '@/features/family/presentation/composables/useMemberNames'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import OutOfDateNotice from '@/features/transaction/presentation/components/OutOfDateNotice.vue'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import {
  noFilters,
  useTransactionFiltersStore,
  type TransactionFilters,
} from '@/features/transaction/presentation/stores/transactionFilters'
import {
  scopesOf,
  useTransactionsStore,
} from '@/features/transaction/presentation/stores/transactions'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { buildReport, reportSpan, type ReportGroup, type ReportRow } from '../report'
import {
  contains,
  periodName,
  periodOf,
  periodTitle,
  shiftPeriod,
  type Period,
} from '../reportPeriod'

const periods: { value: Period; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
]
const kinds: { value: CategoryType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
]
const units: Record<Period, string> = { weekly: 'week', monthly: 'month', yearly: 'year' }

const isPhone = useIsPhone()
const session = useSessionStore()
const family = useFamilyStore()
const wallets = useWalletsStore()
const transactions = useTransactionsStore()
// They name the transactions' wallets and draw their categories.
void wallets.load()
void useCategoriesStore().load()
const nameOf = useMemberNames()
const details = useTransactionDetails()
// A month starts on the day the user is paid.
const months = useIncomeDayStore()
void months.load()

const now = useClock()
const today = computed(() => toIso(now.value))

const period = ref<Period>('monthly')
/** A day in the period on show; null follows today. */
const anchor = ref<IsoDate | null>(null)
const range = computed(() => periodOf(period.value, anchor.value ?? today.value, months.startDay))
const current = computed(() => contains(range.value, today.value))
/** The backend takes no date before 1970. */
const isFirst = computed(
  () => shiftPeriod(period.value, range.value, -1, months.startDay).from < '1970-01-01',
)

function move(count: number) {
  const next = shiftPeriod(period.value, range.value, count, months.startDay)
  anchor.value = contains(next, today.value) ? null : next.from
}

const scopes = computed(() => {
  const { from, to } = reportSpan(period.value, range.value, months.startDay)
  return scopesOf(from, to)
})
watch(scopes, (wanted) => void transactions.load(wanted), { immediate: true })
const copies = useSavedCopiesStore()
const status = computed(() => transactions.statusOf(scopes.value))
/** Only the family's are missing: what is personal shows without them. */
const familyFailed = computed(
  () => status.value === 'error' && transactions.statusOf(scopes.value, ['personal']) === 'ready',
)
/** Only a month depends on the income day: a week and a year show without it. */
const settled = computed(() => period.value !== 'monthly' || months.ready)
const ready = computed(() => settled.value && (status.value === 'ready' || familyFailed.value))

/** The figures stand without the wallets; only their names, and the way to their entries, do not. */
const walletsFailed = computed(
  () => wallets.status === 'error' || (!familyFailed.value && wallets.familyStatus === 'error'),
)

const report = computed(() => {
  if (!ready.value) return null
  // Some of the family's may have been read: a part of them would pass for all.
  const entries = familyFailed.value
    ? transactions.entries.filter((entry) => !entry.family)
    : transactions.entries
  return buildReport(entries, period.value, range.value, today.value, months.startDay)
})

const title = computed(() => periodTitle(period.value, range.value, today.value, months.startDay))
const name = computed(() => periodName(period.value, range.value, months.startDay, today.value))
const badge = computed(() => {
  const net = report.value?.totals.net ?? 0
  return `${name.value} · ${net > 0 ? '+' : net < 0 ? '−' : ''}Rp ${formatCompact(Math.abs(net))}`
})

/** Without a family everything is the user's own. */
const groups = computed(() => [
  { value: 'category' as const, label: 'Category' },
  { value: 'wallet' as const, label: 'Wallet' },
  ...(session.user?.family ? [{ value: 'member' as const, label: 'Member' }] : []),
])
const chosenGroup = ref<ReportGroup>('category')
const group = computed<ReportGroup>(() =>
  groups.value.some(({ value }) => value === chosenGroup.value) ? chosenGroup.value : 'category',
)
const kind = ref<CategoryType>('expense')

function named(row: ReportRow): NamedRow {
  if (group.value === 'category') return { ...row, name: row.key, linked: true }
  if (group.value === 'wallet') {
    const wallet = wallets.find(row.key)
    // The transactions screen has no filter for a wallet without a name.
    const linked = !!wallet && !wallet.unreadable
    return { ...row, name: wallet?.name ?? '…', glyph: wallet?.glyph ?? '··', linked }
  }
  const member = nameOf(row.key)
  const own = row.key === session.user?.id
  const glyph = userInitials(own ? session.user!.name : member)
  return { ...row, name: member, glyph, linked: false }
}
const rows = computed(() => report.value?.rows[kind.value][group.value].map(named) ?? [])

const filters = useTransactionFiltersStore()
/** The transactions screen opens on this period's. */
function filterBy(chosen: Partial<TransactionFilters>) {
  filters.search = ''
  filters.apply({ ...noFilters(), ...range.value, ...chosen })
}
function filterByRow({ key }: NamedRow) {
  const chosen = group.value === 'wallet' ? { wallets: [key] } : { categories: [key] }
  filterBy({ types: [kind.value], ...chosen })
}
</script>

<template>
  <OraPageShell>
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:pt-3 max-sm:pb-24 sm:px-10">
      <div class="mx-auto flex max-w-310 flex-col gap-6 max-sm:gap-4">
        <header
          class="flex flex-wrap items-center justify-between gap-4 max-sm:flex-nowrap max-sm:gap-2"
        >
          <div class="flex flex-col gap-0.5">
            <span class="text-label-large text-on-surface-variant max-sm:text-body-small">{{
              current ? 'Report · so far' : 'Report'
            }}</span>
            <div class="flex items-center gap-2">
              <OraIconButton
                v-if="!isPhone"
                :label="`Previous ${units[period]}`"
                :disabled="isFirst"
                @click="move(-1)"
                class="bg-surface-container text-on-surface! disabled:opacity-38"
              >
                <IconChevronLeft class="size-5!" />
              </OraIconButton>
              <h1
                class="font-display text-display-small font-bold tracking-[-0.5px] max-sm:text-title-large max-sm:font-bold"
              >
                {{ title }}
              </h1>
              <OraIconButton
                v-if="!isPhone"
                :label="`Next ${units[period]}`"
                :disabled="current"
                @click="move(1)"
                class="bg-surface-container text-on-surface! disabled:opacity-38"
              >
                <IconChevronRight class="size-5!" />
              </OraIconButton>
            </div>
          </div>
          <div class="ml-auto flex flex-wrap items-center justify-end gap-4">
            <OraButtonGroup
              v-if="!isPhone"
              label="Period"
              :options="periods"
              :selected="period"
              @select="period = $event"
            />
            <OraHeaderActions />
          </div>
        </header>

        <!-- A phone gives the period its own row, between the arrows. -->
        <div v-if="isPhone" class="flex items-center gap-2">
          <OraIconButton
            :label="`Previous ${units[period]}`"
            :disabled="isFirst"
            @click="move(-1)"
            class="bg-surface-container text-on-surface! disabled:opacity-38"
          >
            <IconChevronLeft class="size-5!" />
          </OraIconButton>
          <OraButtonGroup
            label="Period"
            fill
            class="min-w-0 flex-1"
            :options="periods"
            :selected="period"
            @select="period = $event"
          />
          <OraIconButton
            :label="`Next ${units[period]}`"
            :disabled="current"
            @click="move(1)"
            class="bg-surface-container text-on-surface! disabled:opacity-38"
          >
            <IconChevronRight class="size-5!" />
          </OraIconButton>
        </div>

        <OutOfDateNotice />
        <div
          v-if="familyFailed || family.locked"
          class="flex flex-wrap items-center gap-3 rounded-corner-xl bg-surface-container-high px-5 py-3"
        >
          <p :role="familyFailed ? 'alert' : undefined" class="flex-1 text-body-medium">
            {{
              familyFailed
                ? "Couldn't load your family's transactions. This shows only what is personal."
                : 'Your family is locked on this device. This shows only what is personal.'
            }}
          </p>
          <OraButton
            v-if="familyFailed"
            variant="tonal"
            size="s"
            @click="transactions.load(scopes)"
          >
            Retry
          </OraButton>
        </div>

        <div
          v-if="!report"
          class="flex min-h-60 flex-col items-center justify-center gap-3 rounded-card bg-surface-container-low p-7"
        >
          <template v-if="status === 'error'">
            <span role="alert" class="text-body-medium text-on-surface-variant">
              {{ copies.missingText("Couldn't load your transactions") }}
            </span>
            <OraButton variant="tonal" @click="transactions.load(scopes)">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading your report" />
        </div>
        <template v-else>
          <p v-if="report.uncounted" class="text-body-medium text-on-surface-variant">
            {{ report.uncounted }}.
          </p>
          <p v-if="report.before.uncounted" class="text-body-medium text-on-surface-variant">
            {{ report.before.name }}: {{ report.before.uncounted }}.
          </p>
          <div
            v-if="walletsFailed"
            class="flex flex-wrap items-center gap-3 rounded-corner-xl bg-surface-container-high px-5 py-3"
          >
            <p role="alert" class="flex-1 text-body-medium">
              Couldn't load your wallets, so some names are missing.
            </p>
            <OraButton variant="tonal" size="s" @click="wallets.load()">Retry</OraButton>
          </div>
          <ReportSummary :report="report" />
          <SmartInsight
            :report="report"
            @filter="filterBy({ types: ['expense'], categories: [$event] })"
          />

          <div
            class="flex flex-wrap items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch"
          >
            <OraButtonGroup
              :fill="isPhone"
              label="Group by"
              :options="groups"
              :selected="group"
              @select="chosenGroup = $event"
            />
            <OraButtonGroup
              :fill="isPhone"
              label="Type"
              :options="kinds"
              :selected="kind"
              @select="kind = $event"
            />
          </div>

          <div class="flex flex-wrap items-stretch gap-6">
            <ReportBreakdown
              class="flex-[2_1_560px]"
              :group="group"
              :kind="kind"
              :rows="rows"
              :compared="report.comparable"
              @filter="filterByRow"
            />
            <BiggestExpenses
              class="flex-[1_1_340px]"
              :entries="report.biggest"
              @open="details.open"
            />
          </div>

          <div class="flex flex-wrap items-stretch gap-6">
            <TrendChart class="flex-[2_1_560px]" :trend="report.trend" :badge="badge" />
            <MonthComparison
              class="flex-[1_1_340px]"
              :report="report"
              :period="period"
              :name="name"
            />
          </div>
        </template>
      </div>
    </main>
  </OraPageShell>

  <TransactionDetails :details="details" />
</template>
