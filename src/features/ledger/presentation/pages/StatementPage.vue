<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import { useElementWidth } from '@/core/designsystem/shared/useElementWidth'
import { useIsPhone } from '@/core/designsystem/shared/useIsPhone'
import OraNavPanelButton from '@/core/layout/OraNavPanelButton.vue'
import OraPageHeader from '@/core/layout/OraPageHeader.vue'
import OraPageShell from '@/core/layout/OraPageShell.vue'
import FamilyKeySheet from '@/features/family/presentation/components/FamilyKeySheet.vue'
import OutOfDateNotice from '@/features/transaction/presentation/components/OutOfDateNotice.vue'
import { trialBalance } from '../../domain/balances'
import type { Book } from '../../domain/buildLedger'
import { balanceSheet, profitAndLoss, yearStart } from '../../domain/statements'
import BalanceSides from '../components/BalanceSides.vue'
import ExportButton from '../components/export/ExportButton.vue'
import ExportSheet from '../components/export/ExportSheet.vue'
import LedgerDifference from '../components/LedgerDifference.vue'
import LedgerMatch from '../components/LedgerMatch.vue'
import LedgerStatus from '../components/LedgerStatus.vue'
import LedgerToolbar from '../components/LedgerToolbar.vue'
import StatementTable from '../components/StatementTable.vue'
import { useLedgerScreen } from '../composables/useLedgerScreen'
import { fullDate, noWallets, rangeText, unpostedText } from '../ledgerView'
import {
  balanceSheetView,
  mismatch,
  profitAndLossView,
  trialBalanceView,
  uncheckedText,
} from '../statementView'

type Report = 'trial-balance' | 'profit-and-loss' | 'balance-sheet'

const props = withDefaults(defineProps<{ report: Report; book?: Book }>(), { book: 'personal' })

/** `room` is from which width its columns fit, in px; `heading` what is over a table. */
const REPORTS: Record<Report, { title: string; heading: string; room: number }> = {
  'trial-balance': { title: 'Trial balance', heading: 'All accounts', room: 840 },
  'profit-and-loss': { title: 'Profit and loss', heading: 'Income less expenses', room: 600 },
  'balance-sheet': { title: 'Balance sheet', heading: '', room: 720 },
}

const router = useRouter()
const isPhone = useIsPhone()
const screen = useLedgerScreen(() => props.book)
const { accounting, period } = screen

const content = useTemplateRef('content')
const heading = useTemplateRef('heading')
const width = useElementWidth(content)
const about = computed(() => REPORTS[props.report])
const compact = computed(() => isPhone.value || width.value < about.value.room)

const ledger = computed(() => screen.ledger)
const hasWallets = computed(() =>
  [...(ledger.value?.accounts.values() ?? [])].some(({ type }) => type === 'asset'),
)

const table = computed(() => {
  if (!ledger.value || props.report === 'balance-sheet') return null
  if (props.report === 'trial-balance') {
    const balances = trialBalance(ledger.value, period.range)
    return balances.rows.length ? trialBalanceView(balances, ledger.value) : null
  }
  const results = profitAndLoss(ledger.value, period.range)
  return results.income.rows.length || results.expense.rows.length
    ? profitAndLossView(results, period.range, period.unit)
    : null
})
const sides = computed(() =>
  ledger.value && props.report === 'balance-sheet' && hasWallets.value
    ? balanceSheetView(balanceSheet(ledger.value, period.range), screen.book, period.range)
    : null,
)
const exportable = computed(() => !!table.value || !!sides.value)
const nothing = computed(() => {
  // Without a wallet nothing can have been recorded either: a family says why there is none.
  if (props.report === 'balance-sheet' || (screen.book === 'family' && !hasWallets.value)) {
    return noWallets(screen.book)
  }
  return props.report === 'trial-balance'
    ? {
        title: 'Nothing to add up yet',
        description: 'Your accounts show up here after your first transaction.',
      }
    : {
        title: 'No income or expenses this year',
        description: 'Record a transaction and it shows up here.',
      }
})

/** The profit and loss has no wallets in it to compare with. */
const difference = computed(() =>
  ledger.value && props.report !== 'profit-and-loss'
    ? mismatch(accounting.checks.values(), ledger.value)
    : null,
)
const agrees = computed(() => accounting.allChecked && !difference.value)
const unchecked = computed(() =>
  props.report === 'profit-and-loss' ? '' : uncheckedText(accounting.unreadable),
)
/**
 * What the figures leave out: balances carry everything before them, results the year's. The
 * difference already says it of the wallets that it is about.
 */
const missing = computed(() => {
  if (!ledger.value) return ''
  const explained = (walletId: string) =>
    !!difference.value && !!accounting.checks.get(walletId)?.difference
  const from = props.report === 'profit-and-loss' ? yearStart(period.range) : ''
  return unpostedText(
    ledger.value.unposted.filter(
      ({ walletId, date }) => date >= from && date <= period.range.to && !explained(walletId),
    ),
  )
})

const queryOf = (book: Book) => ({ ...(book === 'family' && { book }), ...screen.periodQuery })
const accountLink = (account: string) => ({
  name: 'ledger',
  params: { account },
  query: queryOf(screen.book),
})
/** The net profit's year to date is in the profit and loss of the same period. */
const balanceLink = (account: string | null) =>
  account === null ? { name: 'profit-and-loss', query: queryOf(screen.book) } : accountLink(account)

async function chooseBook(next: Book) {
  await router.replace({ query: queryOf(next) })
  screen.unlock(next)
}
</script>

<template>
  <OraPageShell no-fab>
    <main class="min-w-0 flex-1 px-4 pt-8 pb-14 max-sm:pt-3 sm:px-8">
      <div ref="content" class="mx-auto flex max-w-310 flex-col gap-6 max-sm:gap-3">
        <div ref="heading" tabindex="-1" class="outline-none">
          <OraPageHeader :overline="isPhone ? period.title : 'Report'" :title="about.title">
            <template #leading><OraNavPanelButton /></template>
            <ExportButton v-if="exportable && !isPhone" @click="screen.exporting.open()" />
          </OraPageHeader>
        </div>
        <LedgerToolbar
          :period="period"
          :book="screen.book"
          :has-family="screen.hasFamily"
          @book="chooseBook"
          @period="period.kind = $event"
        />

        <OutOfDateNotice />
        <LedgerStatus
          v-if="!ledger"
          :failed="accounting.status === 'error'"
          :progress="accounting.progress"
          @retry="accounting.load()"
        />
        <template v-else>
          <p v-if="missing" class="text-body-medium text-on-surface-variant">{{ missing }}</p>
          <p v-if="unchecked" class="text-body-medium text-on-surface-variant">{{ unchecked }}</p>

          <template v-if="sides">
            <header
              class="flex min-h-8 flex-wrap items-center justify-between gap-3 px-4 max-sm:px-2"
            >
              <h2 class="text-title-large font-medium max-sm:text-title-small max-sm:font-semibold">
                On {{ fullDate(period.range.to) }}
              </h2>
              <LedgerMatch v-if="agrees">Balanced</LedgerMatch>
            </header>
            <LedgerDifference v-if="difference" v-bind="difference" />
            <BalanceSides :sides="sides" :compact="compact" :link-to="balanceLink" />
          </template>

          <section
            v-else
            :aria-label="about.title"
            class="flex min-w-0 flex-col gap-4 rounded-card bg-surface-container-low p-2"
          >
            <!-- On a phone the screen's own heading says enough, but for the total's match. -->
            <header
              v-if="about.heading"
              class="flex min-h-8 flex-wrap items-center justify-between gap-3 px-4 pt-2 max-sm:px-3"
              :class="(!table || report === 'profit-and-loss') && 'max-sm:sr-only'"
            >
              <div>
                <h2
                  class="text-title-large font-medium max-sm:text-title-small max-sm:font-semibold"
                >
                  {{ about.heading }}
                </h2>
                <p class="text-body-medium text-on-surface-variant max-sm:hidden">
                  {{ rangeText(period.range) }}
                </p>
              </div>
              <LedgerMatch v-if="table && report === 'trial-balance' && agrees">
                Debits equal credits
              </LedgerMatch>
            </header>
            <LedgerDifference v-if="difference" v-bind="difference" />
            <StatementTable
              v-if="table"
              :statement="table"
              :compact="compact"
              :link-to="accountLink"
              :class="report === 'profit-and-loss' && 'max-sm:pt-3'"
            />
            <OraEmptyState
              v-else
              v-bind="nothing"
              class="rounded-[24px] bg-surface-container-lowest"
            >
              <template #icon><IconTransactions /></template>
            </OraEmptyState>
          </section>
          <ExportButton v-if="exportable && isPhone" size="m" @click="screen.exporting.open()" />
        </template>
      </div>
    </main>
  </OraPageShell>

  <OraOverlay>
    <FamilyKeySheet
      v-if="screen.familyKey.isOpen"
      :return-focus="heading"
      @close="screen.familyKey.close()"
    />
  </OraOverlay>
  <OraOverlay>
    <ExportSheet
      v-if="screen.exporting.isOpen && screen.exportSource"
      :report="report"
      :title="about.title"
      :source="screen.exportSource"
      :return-focus="heading"
      @close="screen.exporting.close()"
    />
  </OraOverlay>
</template>
