<script setup lang="ts">
import { computed } from 'vue'
import { formatDayMonth, type DateRange } from '@/core/common/date'
import { formatRupiah } from '@/core/common/rupiah'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import IconWarningFilled from '@/core/designsystem/icons/IconWarningFilled.vue'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { generalLedger, type Reconciliation } from '../../domain/balances'
import type { Ledger } from '../../domain/buildLedger'
import { categoryAccountId, isTemporary, naturalBalance } from '../../domain/model/Account'
import type { Account } from '../../domain/model/Account'
import type { JournalEntry } from '../../domain/model/JournalEntry'
import {
  accountFigures,
  accountKind,
  accountName,
  balanceText,
  counterAccounts,
  differenceText,
  entryTitle,
  rangeText,
} from '../ledgerView'

const props = defineProps<{
  ledger: Ledger
  account: Account
  range: DateRange
  unit: string
  /** Whether the wallet's entries add up to its balance, where that can be told. */
  check?: Reconciliation
  /** Two lines per entry instead of a table. */
  compact: boolean
  /** The screen's own heading names the account. */
  titled: boolean
}>()

defineEmits<{ open: [entry: JournalEntry, accountId: string] }>()

const categories = useCategoriesStore()
const iconUrl = computed(
  () =>
    categories.list.find(({ type, id }) => categoryAccountId(type, id) === props.account.id)
      ?.iconUrl,
)

// The page only gives an account that the ledger has.
const activity = computed(() => generalLedger(props.ledger, props.account.id, props.range)!)
const figures = computed(() => accountFigures(activity.value, props.range, props.unit))
const rows = computed(() =>
  activity.value.rows.map(({ entry, amount, balance }) => ({
    entry,
    date: formatDayMonth(entry.date),
    title: entryTitle(props.ledger, entry),
    counter: counterAccounts(props.ledger, entry, props.account.id),
    debit: amount > 0 ? formatRupiah(amount) : '',
    credit: amount < 0 ? formatRupiah(-amount) : '',
    balance: balanceText(naturalBalance(props.account, balance)),
    // An opening balance has no transaction to show.
    opens: entry.transactionIds.length > 0,
  })),
)
// Every row shares the columns, which are as wide as the largest amount in them
// (the first and last with the row's own padding).
const line = 'col-span-full grid grid-cols-subgrid'
</script>

<!-- One account in a period: what it held, what moved, and its balance after every entry. -->
<template>
  <section
    :aria-label="accountName(account)"
    class="flex min-w-0 flex-col gap-4 rounded-card bg-surface-container-low px-2 pt-4 pb-2 max-sm:gap-3"
  >
    <header class="flex min-h-8 flex-wrap items-center justify-between gap-3 px-4 max-sm:px-3">
      <div class="flex min-w-0 items-center gap-3">
        <CategoryIcon
          v-if="isTemporary(account)"
          :category="categoryKeyFor(accountName(account))"
          :src="iconUrl"
        />
        <div class="min-w-0">
          <h2 v-if="!titled" class="truncate text-title-large font-medium">
            {{ accountName(account) }}
          </h2>
          <p
            :class="
              titled ? 'text-title-small font-semibold' : 'text-body-medium text-on-surface-variant'
            "
          >
            {{ titled ? accountKind(account) : `${accountKind(account)} · ${rangeText(range)}` }}
          </p>
        </div>
      </div>
      <span
        v-if="check?.difference === 0"
        class="inline-flex min-h-8 items-center gap-2 rounded-full bg-success-container px-3 text-label-large text-on-success-container"
      >
        <IconCheck class="size-4.5" />
        Matches wallet balance
      </span>
    </header>

    <div
      v-if="check?.difference"
      role="status"
      class="flex gap-3 rounded-[20px] bg-warning-container p-4 text-on-warning-container"
    >
      <IconWarningFilled class="size-6 flex-none text-error" />
      <div class="flex min-w-0 flex-col gap-0.5">
        <p class="text-title-small font-semibold">
          {{ formatRupiah(Math.abs(check.difference)) }} difference
        </p>
        <p class="text-body-medium">{{ differenceText(check, ledger.unposted) }}</p>
      </div>
    </div>

    <dl class="grid grid-cols-4 gap-2" :class="compact && 'grid-cols-2!'">
      <div
        v-for="figure in figures"
        :key="figure.label"
        class="flex min-w-0 flex-col gap-1 rounded-[20px] p-4"
        :class="
          figure.main
            ? 'bg-primary-container text-on-primary-container'
            : 'bg-surface-container-lowest'
        "
      >
        <dt class="text-body-medium font-medium">{{ figure.label }}</dt>
        <dd class="text-title-medium font-semibold tabular-nums max-sm:text-[15px]">
          {{ balanceText(figure.amount) }}
        </dd>
        <dd class="text-body-small" :class="!figure.main && 'text-on-surface-variant'">
          {{ figure.note }}
        </dd>
      </div>
    </dl>

    <OraEmptyState
      v-if="!rows.length"
      :title="`No entries this ${unit}`"
      :description="
        isTemporary(account)
          ? 'Nothing was recorded in this category.'
          : 'Nothing moved in this account, so its balance stays the same.'
      "
      class="rounded-[24px] bg-surface-container-lowest"
    >
      <template #icon><IconTransactions /></template>
    </OraEmptyState>

    <ul v-else-if="compact" class="flex flex-col gap-0.75">
      <li v-for="row in rows" :key="row.entry.id" class="group">
        <component
          :is="row.opens ? 'button' : 'div'"
          :type="row.opens ? 'button' : undefined"
          :aria-haspopup="row.opens ? 'dialog' : undefined"
          class="flex w-full items-center justify-between gap-3 rounded-list-inner bg-surface-container-lowest px-4 py-3 text-left group-first:rounded-t-list-outer group-last:rounded-b-list-outer"
          :class="row.opens && 'state-layer focus-ring cursor-pointer'"
          @click="row.opens && $emit('open', row.entry, account.id)"
        >
          <span class="flex min-w-0 flex-col gap-0.5">
            <span class="truncate text-body-medium font-medium">{{ row.title }}</span>
            <span class="truncate text-body-small text-on-surface-variant">
              {{ row.date }} · {{ row.counter }}
            </span>
          </span>
          <span class="flex flex-none flex-col items-end gap-0.5 tabular-nums">
            <span class="text-body-medium font-semibold">
              {{ row.debit ? `Debit ${row.debit}` : `Credit ${row.credit}` }}
            </span>
            <span class="text-body-small text-on-surface-variant">Balance {{ row.balance }}</span>
          </span>
        </component>
      </li>
    </ul>

    <!-- The rows are buttons, so that a table's roles would be lost: each amount names its column. -->
    <div
      v-else
      class="grid grid-cols-[72px_minmax(0,1fr)_minmax(92px,auto)_minmax(92px,auto)_minmax(100px,auto)_36px] gap-x-3"
    >
      <div
        aria-hidden="true"
        class="px-4 pb-2 text-label-medium font-semibold text-on-surface-variant"
        :class="line"
      >
        <span>Date</span>
        <span>Description</span>
        <span class="text-right">Debit</span>
        <span class="text-right">Credit</span>
        <span class="text-right">Balance</span>
      </div>
      <ul class="gap-y-0.75" :class="line">
        <li v-for="row in rows" :key="row.entry.id" class="group" :class="line">
          <component
            :is="row.opens ? 'button' : 'div'"
            :type="row.opens ? 'button' : undefined"
            :aria-haspopup="row.opens ? 'dialog' : undefined"
            class="min-h-16 items-center rounded-list-inner bg-surface-container-lowest px-4 py-3 text-left text-body-medium tabular-nums group-first:rounded-t-list-outer group-last:rounded-b-list-outer"
            :class="[line, row.opens && 'state-layer focus-ring cursor-pointer']"
            @click="row.opens && $emit('open', row.entry, account.id)"
          >
            <span class="whitespace-nowrap text-on-surface-variant">{{ row.date }}</span>
            <span class="flex min-w-0 flex-col">
              <span class="truncate font-medium">{{ row.title }}</span>
              <span class="truncate text-body-small text-on-surface-variant">
                {{ row.counter }}
              </span>
            </span>
            <span class="text-right whitespace-nowrap">
              <span class="sr-only">Debit </span>{{ row.debit || '–' }}
            </span>
            <span class="text-right whitespace-nowrap">
              <span class="sr-only">Credit </span>{{ row.credit || '–' }}
            </span>
            <span class="text-right font-semibold whitespace-nowrap">
              <span class="sr-only">Balance </span>{{ row.balance }}
            </span>
            <IconChevronRight v-if="row.opens" class="size-5" />
          </component>
        </li>
      </ul>
    </div>
  </section>
</template>
