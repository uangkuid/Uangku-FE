<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import BalanceCard from '@/features/home/presentation/components/BalanceCard.vue'
import FamilyKeyBanner from '@/features/home/presentation/components/FamilyKeyBanner.vue'
import FamilyKeySheet from '@/features/family/presentation/components/FamilyKeySheet.vue'
import WalletCreateSheet from '@/features/wallet/presentation/components/WalletCreateSheet.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import MonthSummaryCard from '@/features/home/presentation/components/MonthSummaryCard.vue'
import RecentTransactions from '@/features/home/presentation/components/RecentTransactions.vue'
import TopSpending from '@/features/home/presentation/components/TopSpending.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import { useSessionStore } from '@/core/session/sessionStore'
import { dateParts, formatFullDate, FULL_MONTH_NAMES, monthPeriod, toIso } from '@/core/common/date'
import { useClock } from '@/core/common/useClock'
import { greetingAt, summarizeMonth } from '@/features/home/presentation/monthSummary'
import { useIncomeDayStore } from '@/features/auth/presentation/stores/incomeDay'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OutOfDateNotice from '@/features/transaction/presentation/components/OutOfDateNotice.vue'
import TransactionDetails from '@/features/transaction/presentation/components/TransactionDetails.vue'
import { useTransactionDetails } from '@/features/transaction/presentation/composables/useTransactionDetails'
import { useRecentTransactions } from '@/features/transaction/presentation/composables/useRecentTransactions'
import {
  scopesOf,
  useTransactionsStore,
} from '@/features/transaction/presentation/stores/transactions'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'

const session = useSessionStore()
const isPhone = useIsPhone()

const wallets = useWalletsStore()
void wallets.load()

const router = useRouter()
const family = useFamilyStore()
void family.load()
const familyKey = useOverlay()
const create = useOverlay()
const bannerDismissed = ref(false)
/** Takes focus after a key is entered, when the banner's button that opened the sheet is gone. */
const heading = useTemplateRef('heading')

/** Without the family's data: no family, or its key not entered yet. */
const personalOnly = computed(() => family.status !== 'ready')

const now = useClock()
const today = computed(() => toIso(now.value))
const greeting = computed(() => greetingAt(now.value.getHours()))
// The month starts on the day the user is paid.
const months = useIncomeDayStore()
void months.load()
const month = computed(() => monthPeriod(today.value, months.startDay))
const monthName = computed(() => FULL_MONTH_NAMES[dateParts(today.value).month]!)

const transactions = useTransactionsStore()
// They draw the transactions' categories.
void useCategoriesStore().load()
const details = useTransactionDetails()

/** The family did not open, and has not since: what is personal shows without it. */
const familyFailed = computed(
  () =>
    family.status !== 'ready' &&
    transactions.statusOf([dateParts(today.value).year], ['family']) === 'error',
)
const sources = () =>
  familyFailed.value ? (['personal'] as const) : (['personal', 'family'] as const)
const recent = useRecentTransactions(
  () => today.value,
  5,
  () => true,
  () => [...sources()],
)
/** A month from payday can reach into another year. */
const monthScopes = computed(() => scopesOf(month.value.from, month.value.to))
watch(monthScopes, (wanted) => void transactions.load(wanted), { immediate: true })
const monthStatus = computed(() => transactions.statusOf(monthScopes.value, [...sources()]))
function retry() {
  recent.retry()
  void transactions.load(monthScopes.value)
}

const summary = computed(() =>
  months.ready && monthStatus.value === 'ready'
    ? summarizeMonth(transactions.entries, month.value)
    : null,
)
const monthFailed = computed(() => monthStatus.value === 'error')

function showWallet(id: string) {
  create.close()
  router.push({ name: 'wallet', params: { id } })
}

const ready = computed(() => wallets.status === 'ready')
/** The wallets the card counts: without the family's, while its data is out of reach. */
const shown = computed(() =>
  personalOnly.value ? wallets.list.filter((wallet) => !wallet.family) : wallets.list,
)
/** What this month did to the total. Left out when an entry does not open. */
const monthlyChange = computed(() => summary.value?.change || null)
/** The family's wallets come after the personal ones, and fail on their own. */
const familyWalletsFailed = computed(() => !personalOnly.value && wallets.familyStatus === 'error')
const total = computed(() =>
  ready.value && (personalOnly.value || wallets.familyStatus === 'ready')
    ? shown.value.reduce((sum, wallet) => sum + wallet.balance, 0)
    : null,
)
/** A wallet that does not open counts as nothing: the total then says it is not all of it. */
const partial = computed(() => shown.value.some((wallet) => wallet.unreadable))
/** The card previews the first wallets that are awake and open on this device. */
const previewed = computed(() =>
  shown.value.filter((wallet) => !wallet.sleeping && !wallet.unreadable).slice(0, 3),
)
</script>

<template>
  <OraPageShell>
    <!-- On a phone the recent transactions, last on the screen, fill it down to the navigation. -->
    <main
      class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:flex max-sm:flex-col max-sm:pt-3 max-sm:pb-0 sm:px-10"
    >
      <div class="mx-auto flex max-w-310 flex-col gap-6 max-sm:w-full max-sm:flex-1 max-sm:gap-5">
        <!-- A phone leads with the balance instead, so the greeting is only read out there. -->
        <h1 v-if="isPhone" ref="heading" tabindex="-1" class="sr-only">
          {{ greeting }}, {{ session.user?.name }}
        </h1>
        <header v-else class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-[14px] leading-5 font-medium text-on-surface-variant">
              {{ formatFullDate(today) }}
            </span>
            <h1
              ref="heading"
              tabindex="-1"
              class="font-display text-display-small font-bold tracking-[-0.5px] outline-none"
            >
              {{ greeting }}, {{ session.user?.name }}
            </h1>
          </div>
          <OraHeaderActions />
        </header>

        <FamilyKeyBanner
          v-if="family.locked && !bannerDismissed && !isPhone"
          @enter="familyKey.open()"
          @dismiss="bannerDismissed = true"
        />

        <OutOfDateNotice />
        <div
          v-if="familyFailed"
          class="flex flex-wrap items-center gap-3 rounded-corner-xl bg-surface-container-high px-5 py-3"
        >
          <p role="alert" class="flex-1 text-body-medium">
            Couldn't open your family. This shows only what is personal.
          </p>
          <OraButton variant="tonal" size="s" @click="family.reload()">Retry</OraButton>
        </div>

        <div class="flex flex-wrap items-stretch gap-6">
          <BalanceCard
            class="flex-[2_1_600px]"
            :total="total"
            :partial="partial"
            :unsynced="total === null ? undefined : wallets.unsyncedIn(shown)"
            :monthly-change="monthlyChange"
            :wallets="previewed"
            :wallet-count="ready ? shown.length : null"
            :failed="wallets.status === 'error' || familyWalletsFailed"
            @add-wallet="create.open()"
            @retry="wallets.load()"
          >
            <template v-if="isPhone" #actions>
              <OraHeaderActions compact />
            </template>
            <template v-if="isPhone && family.locked && !bannerDismissed" #banner>
              <FamilyKeyBanner @enter="familyKey.open()" @dismiss="bannerDismissed = true" />
            </template>
          </BalanceCard>
          <MonthSummaryCard
            v-if="!isPhone"
            class="flex-[1_1_320px]"
            :month="monthName"
            :summary="summary"
            :failed="monthFailed"
            @retry="retry"
          />
        </div>

        <!-- On a phone the month's two cards share a row that is swiped sideways. -->
        <div
          v-if="isPhone"
          role="group"
          aria-label="This month"
          tabindex="0"
          class="focus-ring -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 [scrollbar-width:none]"
        >
          <MonthSummaryCard
            class="w-[calc(100%-0.5rem)] flex-none snap-center"
            :month="monthName"
            :summary="summary"
            :failed="monthFailed"
            @retry="retry"
          />
          <TopSpending
            class="w-[calc(100%-0.5rem)] flex-none snap-center"
            :categories="summary?.topSpending ?? null"
            :uncounted="summary?.uncounted"
            :failed="monthFailed"
          />
        </div>

        <div class="flex flex-wrap items-start gap-6 max-sm:flex-1 max-sm:items-stretch">
          <RecentTransactions
            class="flex-[2_1_600px]"
            :transactions="recent.entries"
            :status="recent.status"
            :incomplete="recent.incomplete"
            @open="details.open"
            @retry="retry"
          />
          <TopSpending
            v-if="!isPhone"
            class="flex-[1_1_320px]"
            :categories="summary?.topSpending ?? null"
            :uncounted="summary?.uncounted"
            :failed="monthFailed"
          />
        </div>
      </div>
    </main>
  </OraPageShell>

  <TransactionDetails :details="details" />
  <OraOverlay>
    <FamilyKeySheet v-if="familyKey.isOpen" :return-focus="heading" @close="familyKey.close()" />
  </OraOverlay>
  <OraOverlay>
    <WalletCreateSheet
      v-if="create.isOpen"
      :personal-only="personalOnly"
      :wallets="wallets"
      @close="create.close()"
      @show="showWallet"
    />
  </OraOverlay>
</template>
