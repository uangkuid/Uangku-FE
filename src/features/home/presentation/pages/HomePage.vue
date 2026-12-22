<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BalanceCard from '@/features/home/presentation/components/BalanceCard.vue'
import FamilyKeyBanner from '@/features/home/presentation/components/FamilyKeyBanner.vue'
import FamilyKeySheet from '@/features/family/presentation/components/FamilyKeySheet.vue'
import WalletCreateSheet from '@/features/wallet/presentation/components/WalletCreateSheet.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { homeScenario } from '@/features/home/data/prototype/scenario'
import MonthSummaryCard from '@/features/home/presentation/components/MonthSummaryCard.vue'
import RecentTransactions from '@/features/home/presentation/components/RecentTransactions.vue'
import TopSpending from '@/features/home/presentation/components/TopSpending.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import { useSessionStore } from '@/core/session/sessionStore'
import { homeData } from '@/features/home/data/prototype/home'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'

const { today, greeting } = homeData
const session = useSessionStore()
const isPhone = useIsPhone()

const wallets = useWalletsStore()
void wallets.load()

/* Prototype: which account state to draw comes from `?scenario=`, see `scenario.ts`. */
const route = useRoute()
const scenario = computed(() => homeScenario(route.query.scenario))
const router = useRouter()
const family = useFamilyStore()
void family.load()
/* Prototype: `?scenario=family-key` draws the locked state, whatever the family's real state is. */
const familyLocked = computed(() => family.locked || scenario.value === 'family-key')
const familyKey = useOverlay()
const create = useOverlay()
const bannerDismissed = ref(false)
/** Takes focus after a key is entered, when the banner's button that opened the sheet is gone. */
const heading = useTemplateRef('heading')

const isNewAccount = computed(() => scenario.value === 'new-account')
/** Without the family's data: no family, or its key not entered yet. */
const personalOnly = computed(
  () => scenario.value === 'no-family' || familyLocked.value || family.status !== 'ready',
)
const month = computed(() => {
  if (isNewAccount.value) return { ...homeData.month, income: 0, spending: 0, spentPercent: 0 }
  return personalOnly.value ? { ...homeData.month, ...homeData.personal.month } : homeData.month
})
const monthlyChange = computed(() => {
  if (isNewAccount.value) return null
  return personalOnly.value ? homeData.personal.monthlyChange : homeData.monthlyChange
})
const transactions = computed(() => {
  if (isNewAccount.value) return []
  return personalOnly.value
    ? homeData.transactions.filter((transaction) => !('family' in transaction))
    : homeData.transactions
})
const topSpending = computed(() => (isNewAccount.value ? [] : homeData.topSpending))

function showWallet(id: string) {
  create.close()
  router.push({ name: 'wallet', params: { id } })
}

const ready = computed(() => wallets.status === 'ready')
/** The wallets the card counts: without the family's, while its data is out of reach. */
const shown = computed(() =>
  personalOnly.value ? wallets.list.filter((wallet) => !wallet.family) : wallets.list,
)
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
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:pt-3 max-sm:pb-24 sm:px-10">
      <div class="mx-auto flex max-w-310 flex-col gap-6 max-sm:gap-5">
        <!-- A phone leads with the balance instead, so the greeting is only read out there. -->
        <h1 v-if="isPhone" ref="heading" tabindex="-1" class="sr-only">
          {{ greeting }}, {{ session.user?.name }}
        </h1>
        <header v-else class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-[14px] leading-5 font-medium text-on-surface-variant">
              {{ today }}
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
          v-if="familyLocked && !bannerDismissed && !isPhone"
          @enter="familyKey.open()"
          @dismiss="bannerDismissed = true"
        />

        <div class="flex flex-wrap items-stretch gap-6">
          <BalanceCard
            class="flex-[2_1_600px]"
            :total="total"
            :partial="partial"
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
            <template v-if="isPhone && familyLocked && !bannerDismissed" #banner>
              <FamilyKeyBanner @enter="familyKey.open()" @dismiss="bannerDismissed = true" />
            </template>
          </BalanceCard>
          <MonthSummaryCard
            v-if="!isPhone"
            class="flex-[1_1_320px]"
            :month="month.name"
            :income="month.income"
            :spending="month.spending"
            :spent-percent="month.spentPercent"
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
            :month="month.name"
            :income="month.income"
            :spending="month.spending"
            :spent-percent="month.spentPercent"
          />
          <TopSpending
            class="w-[calc(100%-0.5rem)] flex-none snap-center"
            :categories="topSpending"
          />
        </div>

        <div class="flex flex-wrap items-start gap-6">
          <RecentTransactions class="flex-[2_1_600px]" :transactions="transactions" />
          <TopSpending v-if="!isPhone" class="flex-[1_1_320px]" :categories="topSpending" />
        </div>
      </div>
    </main>
  </OraPageShell>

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
