<script setup lang="ts">
import { computed } from 'vue'
import OraLinearProgress from '@/core/designsystem/linear-progress/OraLinearProgress.vue'
import type { CategoryType } from '@/core/model'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'
import { changeOf, type Report } from '../report'

const props = defineProps<{ report: Report }>()

const signed = (amount: number) => (amount ? formatSignedRupiah(amount) : formatRupiah(0))

const rate = computed(() => {
  const value = props.report.savingsRate
  if (value === null) return '–'
  const digits = Math.abs(value).toLocaleString('id-ID', { maximumFractionDigits: 1 })
  return `${value < 0 && digits !== '0' ? '−' : ''}${digits}%`
})

const trends = { good: 'text-success', bad: 'text-error', flat: 'text-on-surface-variant' }

/** How an amount moved; the amount itself when there is no percentage of it. */
function pill(type: CategoryType) {
  const { name, totals } = props.report.before
  if (!totals) return null
  const change = totals[type] ? changeOf(type, props.report.totals[type], totals[type]) : null
  return change
    ? { text: `${change.text} vs ${name}`, color: trends[change.trend] }
    : { text: `${name}: ${formatRupiah(totals[type])}`, color: trends.flat }
}
const income = computed(() => pill('income'))
const expense = computed(() => pill('expense'))

const cardClasses = 'flex flex-col gap-2 rounded-corner-xl p-6 max-sm:p-4'
const figureClasses =
  'font-display text-[26px] leading-9 font-bold tabular-nums max-sm:text-[18px] max-sm:leading-7 max-sm:font-bold'
const pillClasses =
  'inline-flex min-h-7 items-center self-start rounded-corner-lg px-3 py-1 text-label-medium font-semibold'
</script>

<!-- The period in four figures. -->
<template>
  <dl
    class="grid grid-cols-[repeat(auto-fit,minmax(min(230px,100%),1fr))] gap-4 max-sm:grid-cols-2 max-sm:gap-2.5"
  >
    <div class="bg-primary text-on-primary" :class="cardClasses">
      <dt class="text-label-large">Net cashflow</dt>
      <dd :class="figureClasses">{{ signed(report.totals.net) }}</dd>
      <dd
        v-if="report.before.totals"
        class="bg-primary-container text-on-primary-container"
        :class="pillClasses"
      >
        {{ report.before.name }}: {{ signed(report.before.totals.net) }}
      </dd>
    </div>
    <div class="bg-success-container text-on-success-container" :class="cardClasses">
      <dt class="text-label-large">Income</dt>
      <dd :class="figureClasses">{{ formatRupiah(report.totals.income) }}</dd>
      <dd v-if="income" class="bg-surface-container-lowest" :class="[pillClasses, income.color]">
        {{ income.text }}
      </dd>
    </div>
    <div class="bg-error-container text-on-error-container" :class="cardClasses">
      <dt class="text-label-large">Expense</dt>
      <dd :class="figureClasses">{{ formatRupiah(report.totals.expense) }}</dd>
      <dd v-if="expense" class="bg-surface-container-lowest" :class="[pillClasses, expense.color]">
        {{ expense.text }}
      </dd>
    </div>
    <div class="bg-tertiary-container text-on-tertiary-container" :class="cardClasses">
      <dt class="text-label-large">Savings rate</dt>
      <dd :class="figureClasses">{{ rate }}</dd>
      <dd v-if="report.savingsRate !== null" class="mt-2.25">
        <OraLinearProgress
          :value="Math.max(report.savingsRate, 0)"
          :label="`Savings rate ${rate}`"
          :thickness="10"
          indicator-class="bg-tertiary"
          track-class="bg-surface-container-lowest"
        />
      </dd>
      <dd v-else class="text-body-small">No income to save from</dd>
    </div>
  </dl>
</template>
