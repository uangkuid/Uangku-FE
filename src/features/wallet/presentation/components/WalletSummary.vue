<script setup lang="ts">
import { computed } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import CumulativeChart from '@/core/designsystem/chart/CumulativeChart.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { dateParts, FULL_MONTH_NAMES, toIso } from '@/core/common/date'
import { useClock } from '@/core/common/useClock'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
import { useRecentTransactions } from '@/features/transaction/presentation/composables/useRecentTransactions'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import {
  noFilters,
  useTransactionFiltersStore,
} from '@/features/transaction/presentation/stores/transactionFilters'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'
import WalletBalanceCard from '@/features/wallet/presentation/components/WalletBalanceCard.vue'
import WalletRecentTransactions from '@/features/wallet/presentation/components/WalletRecentTransactions.vue'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import { walletMonth } from '@/features/wallet/presentation/walletMonth'

const props = defineProps<{ wallet: WalletAccount }>()
/** Hides the amounts from onlookers. */
const hidden = defineModel<boolean>('hidden', { required: true })

const now = useClock()
const today = computed(() => toIso(now.value))
const monthName = computed(() => FULL_MONTH_NAMES[dateParts(today.value).month]!)

const transactions = useTransactionsStore()
// They draw the transactions' categories.
void useCategoriesStore().load()
const details = useTransactionDetails()

const recent = useRecentTransactions(
  () => today.value,
  6,
  (entry) => entry.walletId === props.wallet.id,
)
/** Null while this year is not read, and for a family wallet, whose transactions cannot be. */
const month = computed(() =>
  recent.yearStatus === 'ready' && !props.wallet.family
    ? walletMonth(
        transactions.entries.filter((entry) => entry.walletId === props.wallet.id),
        today.value,
      )
    : null,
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
        :income="month?.income ?? null"
        :spending="month?.spending ?? null"
      />

      <OraCard
        v-if="!wallet.family"
        class="gap-5 pt-6 pr-8 pb-5 pl-7 max-sm:px-4"
        aria-labelledby="asset-title"
      >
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
              <span class="h-1 w-3.5 rounded-full bg-error"></span>Expense
            </span>
          </div>
        </div>
        <CumulativeChart
          v-if="month"
          v-bind="month.chart"
          :hidden="hidden"
          :label="`Cumulative income and expenses in ${monthName}`"
        />
        <div
          v-else
          class="flex min-h-60 flex-col items-center justify-center gap-3 rounded-list-outer bg-surface-container-lowest p-7"
        >
          <template v-if="recent.yearStatus === 'error'">
            <span role="alert" class="text-body-medium text-on-surface-variant">
              Couldn't load this month
            </span>
            <OraButton variant="tonal" @click="recent.retry()">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading this month" />
        </div>
      </OraCard>
    </div>

    <WalletRecentTransactions
      v-if="!wallet.family"
      :transactions="recent.entries"
      :status="recent.status"
      :incomplete="recent.incomplete"
      :hidden="hidden"
      @open="details.open"
      @retry="recent.retry()"
      @see-all="filterByWallet"
    />
    <!-- The backend lists only what the user recorded themself, not the other members' entries. -->
    <OraCard v-else class="gap-1 px-6 py-6" aria-labelledby="last-title">
      <h2 id="last-title" class="text-title-large font-semibold">Last Transactions</h2>
      <p class="text-body-medium text-on-surface-variant">
        Transactions in family wallets can't be shown here yet.
      </p>
    </OraCard>

    <TransactionDetails :details="details" :hidden="hidden" />
  </div>
</template>
