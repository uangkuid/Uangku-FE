<script setup lang="ts">
import BalanceCard from '@/features/home/presentation/components/BalanceCard.vue'
import MonthSummaryCard from '@/features/home/presentation/components/MonthSummaryCard.vue'
import RecentTransactions from '@/features/home/presentation/components/RecentTransactions.vue'
import TopSpending from '@/features/home/presentation/components/TopSpending.vue'
import OraHeaderActions from '@/core/layout/OraHeaderActions.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import { homeData } from '@/features/home/data/prototype/home'

const { today, greeting, month } = homeData
const session = useSessionStore()
</script>

<template>
  <OraPageShell>
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 sm:px-10">
      <div class="mx-auto flex max-w-310 flex-col gap-6">
        <header class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-[14px] leading-5 font-medium text-on-surface-variant">
              {{ today }}
            </span>
            <h1
              class="font-display text-headline-small font-bold tracking-[-0.5px] sm:text-display-small sm:font-bold"
            >
              {{ greeting }}, {{ session.user?.name }}
            </h1>
          </div>
          <OraHeaderActions />
        </header>

        <div class="flex flex-wrap items-stretch gap-6">
          <BalanceCard
            class="flex-[2_1_600px]"
            :total="homeData.totalBalance"
            :monthly-change="homeData.monthlyChange"
            :wallets="homeData.wallets"
            :wallet-count="homeData.walletCount"
          />
          <MonthSummaryCard
            class="flex-[1_1_320px]"
            :month="month.name"
            :income="month.income"
            :spending="month.spending"
            :spent-percent="month.spentPercent"
          />
        </div>

        <div class="flex flex-wrap items-start gap-6">
          <RecentTransactions class="flex-[2_1_600px]" :transactions="homeData.transactions" />
          <TopSpending class="flex-[1_1_320px]" :categories="homeData.topSpending" />
        </div>
      </div>
    </main>
  </OraPageShell>
</template>
