<script setup lang="ts">
import { computed } from 'vue'
import BalanceCard from '@/features/home/presentation/components/BalanceCard.vue'
import MonthSummaryCard from '@/features/home/presentation/components/MonthSummaryCard.vue'
import RecentTransactions from '@/features/home/presentation/components/RecentTransactions.vue'
import TopSpending from '@/features/home/presentation/components/TopSpending.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import { useSessionStore } from '@/core/session/sessionStore'
import { homeData } from '@/features/home/data/prototype/home'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'

const { today, greeting, month } = homeData
const session = useSessionStore()
const isPhone = useIsPhone()

const wallets = useWalletsStore()
void wallets.load()

const ready = computed(() => wallets.status === 'ready')
const total = computed(() =>
  ready.value ? wallets.list.reduce((sum, wallet) => sum + wallet.balance, 0) : null,
)
/** The card previews the first wallets that are awake and open on this device. */
const previewed = computed(() =>
  wallets.list.filter((wallet) => !wallet.sleeping && !wallet.unreadable).slice(0, 3),
)
</script>

<template>
  <OraPageShell>
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:pt-3 max-sm:pb-24 sm:px-10">
      <div class="mx-auto flex max-w-310 flex-col gap-6 max-sm:gap-5">
        <!-- A phone leads with the balance instead, so the greeting is only read out there. -->
        <h1 v-if="isPhone" class="sr-only">{{ greeting }}, {{ session.user?.name }}</h1>
        <header v-else class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-[14px] leading-5 font-medium text-on-surface-variant">
              {{ today }}
            </span>
            <h1 class="font-display text-display-small font-bold tracking-[-0.5px]">
              {{ greeting }}, {{ session.user?.name }}
            </h1>
          </div>
          <OraHeaderActions />
        </header>

        <div class="flex flex-wrap items-stretch gap-6">
          <BalanceCard
            class="flex-[2_1_600px]"
            :total="total"
            :monthly-change="homeData.monthlyChange"
            :wallets="previewed"
            :wallet-count="ready ? wallets.list.length : null"
            :failed="wallets.status === 'error'"
            @retry="wallets.load()"
          >
            <template v-if="isPhone" #actions>
              <OraHeaderActions compact />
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
            :categories="homeData.topSpending"
          />
        </div>

        <div class="flex flex-wrap items-start gap-6">
          <RecentTransactions class="flex-[2_1_600px]" :transactions="homeData.transactions" />
          <TopSpending
            v-if="!isPhone"
            class="flex-[1_1_320px]"
            :categories="homeData.topSpending"
          />
        </div>
      </div>
    </main>
  </OraPageShell>
</template>
