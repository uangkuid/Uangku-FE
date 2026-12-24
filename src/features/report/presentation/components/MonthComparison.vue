<script setup lang="ts">
import { computed } from 'vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import { formatCompact } from '@/core/common/rupiah'
import { changeOf, type Change, type Report } from '../report'
import type { Period } from '../reportPeriod'

const props = defineProps<{
  report: Report
  period: Period
  /** Names the period on show, in short. */
  name: string
}>()

const titles: Record<Period, string> = {
  weekly: 'Week vs week',
  monthly: 'Month vs month',
  yearly: 'Year vs year',
}
const trends = {
  good: 'bg-success-container text-on-success-container',
  bad: 'bg-error-container text-on-error-container',
  flat: 'bg-surface-container-high text-on-surface-variant',
}

const short = (amount: number) => `Rp ${formatCompact(amount)}`
const signed = (amount: number) =>
  amount ? `${amount < 0 ? '−' : '+'}${short(Math.abs(amount))}` : short(0)

/** A percentage of a net that may be negative says nothing, so this names the difference. */
function netChange(now: number, before: number): Change {
  if (before < 0 && now >= 0) return { text: 'Back to positive', trend: 'good' }
  if (before >= 0 && now < 0) return { text: 'Turned negative', trend: 'bad' }
  if (now === before) return { text: '= same', trend: 'flat' }
  const text = `${now > before ? '▲' : '▼'} ${short(Math.abs(now - before))}`
  return { text, trend: now > before ? 'good' : 'bad' }
}

const rows = computed(() => {
  const now = props.report.totals
  const before = props.report.before.totals
  if (!before) return []
  return [
    {
      label: 'Total expense',
      from: short(before.expense),
      to: short(now.expense),
      change: changeOf('expense', now.expense, before.expense),
      color: 'text-error',
    },
    {
      label: 'Total income',
      from: short(before.income),
      to: short(now.income),
      change: changeOf('income', now.income, before.income),
      color: 'text-success',
    },
    {
      label: 'Net cashflow',
      from: signed(before.net),
      to: signed(now.net),
      change: netChange(now.net, before.net),
      color: 'text-primary',
    },
  ]
})
</script>

<!-- The period next to the one before it. -->
<template>
  <OraCard class="gap-4 p-6" aria-labelledby="comparison-title">
    <div class="flex items-baseline justify-between gap-3">
      <h2 id="comparison-title" class="text-title-medium font-semibold">{{ titles[period] }}</h2>
      <span class="text-right text-body-small text-on-surface-variant">
        {{ report.before.name }} → {{ name }}
      </span>
    </div>
    <p v-if="!rows.length" class="text-body-medium text-on-surface-variant">
      {{
        report.before.uncounted
          ? `What was recorded in ${report.before.name} can't be opened, so there is nothing to compare with.`
          : `Nothing recorded in ${report.before.name} to compare with.`
      }}
    </p>
    <div
      v-for="row in rows"
      :key="row.label"
      class="flex flex-col gap-1.5 rounded-corner-lg-inc bg-surface-container-lowest px-4.5 py-4"
    >
      <div class="flex min-h-6 items-center justify-between gap-2">
        <span class="text-[13px] leading-4.5 text-on-surface-variant">{{ row.label }}</span>
        <span
          v-if="row.change"
          class="inline-flex h-6 items-center rounded-full px-2.5 text-label-medium font-bold"
          :class="trends[row.change.trend]"
        >
          {{ row.change.text }}
        </span>
      </div>
      <div class="flex items-baseline gap-2 tabular-nums">
        <span class="text-body-medium text-on-surface-variant">{{ row.from }}</span>
        <span aria-hidden="true" class="text-on-surface-variant">→</span>
        <span class="sr-only">to</span>
        <span class="font-display text-title-large font-bold" :class="row.color">
          {{ row.to }}
        </span>
      </div>
    </div>
  </OraCard>
</template>
