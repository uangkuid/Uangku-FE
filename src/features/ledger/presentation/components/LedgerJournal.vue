<script setup lang="ts">
import { computed } from 'vue'
import { formatDayMonth, type DateRange } from '@/core/common/date'
import { formatDigits, formatRupiah } from '@/core/common/rupiah'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import type { Ledger } from '../../domain/buildLedger'
import type { JournalEntry } from '../../domain/model/JournalEntry'
import { accountName, entryKind, entryTitle } from '../ledgerView'

const props = defineProps<{
  ledger: Ledger
  range: DateRange
  unit: string
  /** The lines of an entry under it instead of a table. */
  compact: boolean
}>()

defineEmits<{ open: [entry: JournalEntry] }>()

const rows = computed(() =>
  props.ledger.entries
    .filter(({ date }) => date >= props.range.from && date <= props.range.to)
    .map((entry) => ({
      entry,
      date: formatDayMonth(entry.date),
      title: entryTitle(props.ledger, entry),
      kind: entryKind(props.ledger, entry),
      // The debit first, as an accountant writes it.
      lines: [...entry.lines]
        .sort((a, b) => b.amount - a.amount)
        .map(({ accountId, amount }) => ({
          id: accountId,
          name: accountName(props.ledger.accounts.get(accountId)!),
          debit: amount > 0,
          text: formatRupiah(Math.abs(amount)),
        })),
      opens: entry.transactionIds.length > 0,
    })),
)
/** The debits, which the credits always equal. */
const total = computed(() =>
  formatRupiah(
    rows.value
      .flatMap(({ entry }) => entry.lines)
      .reduce((sum, { amount }) => sum + Math.max(amount, 0), 0),
  ),
)
const totalText = computed(() => {
  const count = rows.value.length
  return `Total · ${formatDigits(count)} ${count === 1 ? 'entry' : 'entries'}`
})

const columns = 'grid grid-cols-[64px_minmax(0,1fr)_minmax(0,1.3fr)_104px_104px_20px] gap-x-4'
</script>

<!-- Every entry of a period, with both of its sides. -->
<template>
  <section
    aria-label="Journal"
    class="flex flex-col gap-2 rounded-card bg-surface-container-low p-2"
  >
    <OraEmptyState
      v-if="!rows.length"
      :title="`No entries this ${unit}`"
      description="What you record in this period appears here."
      class="rounded-[24px] bg-surface-container-lowest"
    >
      <template #icon><IconTransactions /></template>
    </OraEmptyState>
    <template v-else>
      <div
        v-if="!compact"
        aria-hidden="true"
        class="px-4 pt-3 text-label-medium font-semibold text-on-surface-variant"
        :class="columns"
      >
        <span>Date</span>
        <span>Entry</span>
        <span>Account</span>
        <span class="text-right">Debit</span>
        <span class="text-right">Credit</span>
      </div>
      <ul class="flex flex-col gap-0.75">
        <li v-for="row in rows" :key="row.entry.id" class="group">
          <component
            :is="row.opens ? 'button' : 'div'"
            :type="row.opens ? 'button' : undefined"
            :aria-haspopup="row.opens ? 'dialog' : undefined"
            class="w-full rounded-list-inner bg-surface-container-lowest px-4 py-3 text-left text-body-medium tabular-nums group-first:rounded-t-list-outer group-last:rounded-b-list-outer"
            :class="[
              compact ? 'flex flex-col gap-1.5' : [columns, 'items-center'],
              row.opens && 'state-layer focus-ring cursor-pointer',
            ]"
            @click="row.opens && $emit('open', row.entry)"
          >
            <template v-if="compact">
              <span class="truncate font-medium">{{ row.title }}</span>
              <span class="text-body-small text-on-surface-variant">
                {{ row.date }} · {{ row.kind }}
              </span>
              <span
                v-for="line in row.lines"
                :key="line.id"
                class="flex justify-between gap-3"
                :class="!line.debit && 'pl-4'"
              >
                <span class="min-w-0 truncate">{{ line.name }}</span>
                <span class="whitespace-nowrap">
                  {{ line.debit ? 'Debit' : 'Credit' }} {{ line.text }}
                </span>
              </span>
            </template>
            <template v-else>
              <span class="row-span-2 text-on-surface-variant">{{ row.date }}</span>
              <span class="row-span-2 flex min-w-0 flex-col">
                <span class="truncate font-medium">{{ row.title }}</span>
                <span class="text-body-small text-on-surface-variant">{{ row.kind }}</span>
              </span>
              <span
                v-for="line in row.lines"
                :key="line.id"
                class="col-span-3 col-start-3 grid grid-cols-subgrid py-1"
              >
                <span class="truncate" :class="!line.debit && 'pl-6'">{{ line.name }}</span>
                <span
                  class="text-right whitespace-nowrap"
                  :class="line.debit ? 'col-start-2' : 'col-start-3'"
                >
                  <span class="sr-only">{{ line.debit ? 'Debit' : 'Credit' }} </span>{{ line.text }}
                </span>
              </span>
              <IconChevronRight
                v-if="row.opens"
                class="col-start-6 row-span-2 row-start-1 size-5"
              />
            </template>
          </component>
        </li>
      </ul>
      <dl
        class="rounded-[24px] bg-primary-container px-4 py-4 text-body-medium font-semibold text-on-primary-container tabular-nums"
        :class="compact ? 'flex flex-col gap-1' : columns"
      >
        <dt :class="!compact && 'col-span-3'">{{ totalText }}</dt>
        <dd v-for="side in ['Debit', 'Credit']" :key="side" class="flex justify-between gap-3">
          <span class="font-normal" :class="!compact && 'sr-only'">{{ side }}</span>
          <span class="ml-auto whitespace-nowrap">{{ total }}</span>
        </dd>
      </dl>
    </template>
  </section>
</template>
