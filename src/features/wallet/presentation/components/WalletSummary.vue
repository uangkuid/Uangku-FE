<script setup lang="ts">
import { computed, watch } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import CumulativeChart from '@/core/designsystem/chart/CumulativeChart.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { dateParts, FULL_MONTH_NAMES, monthPeriod, toIso } from '@/core/common/date'
import { useClock } from '@/core/common/useClock'
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
import { useRecentTransactions } from '@/features/transaction/presentation/composables/useRecentTransactions'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import {
  noFilters,
  useTransactionFiltersStore,
} from '@/features/transaction/presentation/stores/transactionFilters'
import {
  scopesOf,
  useTransactionsStore,
  type Source,
} from '@/features/transaction/presentation/stores/transactions'
import WalletBalanceCard from '@/features/wallet/presentation/components/WalletBalanceCard.vue'
import WalletRecentTransactions from '@/features/wallet/presentation/components/WalletRecentTransactions.vue'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { walletMonth } from '@/features/wallet/presentation/walletMonth'

const props = defineProps<{ wallet: WalletAccount }>()
/** Hides the amounts from onlookers. */
const hidden = defineModel<boolean>('hidden', { required: true })

const now = useClock()
const today = computed(() => toIso(now.value))
// The month starts on the day the user is paid.
const months = useIncomeDayStore()
void months.load()
const period = computed(() => monthPeriod(today.value, months.startDay))
const monthName = computed(() => FULL_MONTH_NAMES[dateParts(today.value).month]!)

const transactions = useTransactionsStore()
// They draw the transactions' categories.
void useCategoriesStore().load()
const details = useTransactionDetails()

const sources = computed<Source[]>(() => [props.wallet.family ? 'family' : 'personal'])
const recent = useRecentTransactions(
  () => today.value,
  6,
  (entry) => entry.walletId === props.wallet.id,
  () => sources.value,
)
/** A month from payday can reach into another year. */
const scopes = computed(() => scopesOf(period.value.from, period.value.to))
watch(scopes, (wanted) => void transactions.load(wanted), { immediate: true })
const monthStatus = computed(() => transactions.statusOf(scopes.value, sources.value))
function retryMonth() {
  recent.retry()
  void transactions.load(scopes.value)
}
/** Null while the month is not read. */
const month = computed(() =>
  months.ready && monthStatus.value === 'ready'
    ? walletMonth(
        transactions.entries.filter((entry) => entry.walletId === props.wallet.id),
        period.value,
        today.value,
      )
    : null,
)

// Other members write in a family wallet too: what was read before is read again, quietly. That is the
// whole wallet, since one that did not open may open now.
const wallets = useWalletsStore()
watch(
  () => props.wallet.id,
  () => {
    if (!props.wallet.family) return
    void transactions.refreshFamily()
    void wallets.refreshFamily()
  },
  { immediate: true },
)

const filters = useTransactionFiltersStore()
/** The transactions screen opens on this wallet's. */
function filterByWallet() {
  filters.search = ''
  filters.apply({ ...noFilters(), wallets: [props.wallet.id] })
}
</script>

<!-- A wallet's balance, its month and its latest transactions. -->
<template>
  <div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
    <div class="flex min-w-0 flex-col gap-4">
      <WalletBalanceCard
        v-model:hidden="hidden"
        :balance="wallet.unreadable ? null : wallet.balance"
        :unsynced="wallet.unsynced"
        :income="month?.income ?? null"
        :spending="month?.spending ?? null"
      />

      <OraCard class="gap-5 pt-6 pr-8 pb-5 pl-7 max-sm:px-4" aria-labelledby="asset-title">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="flex flex-col gap-1">
            <h2 id="asset-title" class="text-title-large font-semibold">Asset Summary</h2>
            <p class="text-body-medium text-on-surface-variant">
              Track your income and expenses this month.
            </p>
            <p v-if="month?.uncounted" class="text-body-medium text-on-surface-variant">
              {{ month.uncounted }}
            </p>
          </div>
          <div class="flex gap-2 text-label-large">
            <span
              class="inline-flex h-8 items-center gap-2 rounded-full bg-success-container px-3 text-on-success-container"
            >
              <span class="h-1 w-3.5 rounded-full bg-success"></span>Income
            </span>
            <span
              class="inline-flex h-8 items-center gap-2 rounded-full bg-error-container px-3 text-on-error-container"
            >
              <!-- Two dashes, as the line is drawn. -->
              <span class="flex w-3.5 gap-0.5">
                <span class="h-1 flex-1 rounded-full bg-error"></span>
                <span class="h-1 flex-1 rounded-full bg-error"></span>
              </span>
              Expense
            </span>
          </div>
        </div>
        <CumulativeChart
          v-if="month"
          v-bind="month.chart"
          :hidden="hidden"
          dashed-spending
          headroom
          :label="`Cumulative income and expenses in ${monthName}`"
        />
        <div
          v-else
          class="flex min-h-60 flex-col items-center justify-center gap-3 rounded-list-outer bg-surface-container-lowest p-7"
        >
          <template v-if="monthStatus === 'error'">
            <span role="alert" class="text-body-medium text-on-surface-variant">
              Couldn't load this month
            </span>
            <OraButton variant="tonal" @click="retryMonth">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading this month" />
        </div>
      </OraCard>
    </div>

    <WalletRecentTransactions
      :transactions="recent.entries"
      :status="recent.status"
      :incomplete="recent.incomplete"
      :hidden="hidden"
      @open="details.open"
      @retry="recent.retry()"
      @see-all="filterByWallet"
    />

    <TransactionDetails :details="details" :hidden="hidden" />
  </div>
</template>
