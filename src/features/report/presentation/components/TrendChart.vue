<script setup lang="ts">
import { computed } from 'vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import { formatCompact, formatRupiah } from '@/core/common/rupiah'
import { chartMax, type Report } from '../report'

const props = defineProps<{
  trend: Report['trend']
  /** What the badge on the chart says: the period on show and its net. */
  badge: string
}>()

const points = computed(() => props.trend.points)
const last = computed(() => points.value.length - 1)
const max = computed(() => chartMax(points.value.flatMap((point) => [point.income, point.expense])))
const ticks = computed(() =>
  [3, 2, 1, 0].map((third) => formatCompact(Math.round((max.value * third) / 3))),
)
const summary = computed(
  () =>
    `Income and expense trend. ${points.value
      .map(
        ({ label, income, expense }) =>
          `${label}: income ${formatRupiah(income)}, expense ${formatRupiah(expense)}`,
      )
      .join('. ')}.`,
)

const x = (point: number) => (point / (props.trend.labels.length - 1)) * 100
const y = (value: number) => 100 - (value / max.value) * 100
/** The curve must not swing below zero, or above the chart, between two points. */
const inside = (value: number) => Math.min(Math.max(value, 0), 100)

/** A Catmull-Rom curve through the points, as cubic Bézier segments. */
function smooth(values: number[]) {
  const spots = values.map((value, index) => [x(index), y(value)] as const)
  return spots.slice(0, -1).reduce((path, from, index) => {
    const to = spots[index + 1]!
    const before = spots[index - 1] ?? from
    const after = spots[index + 2] ?? to
    const first = [from[0] + (to[0] - before[0]) / 6, inside(from[1] + (to[1] - before[1]) / 6)]
    const second = [to[0] - (after[0] - from[0]) / 6, inside(to[1] - (after[1] - from[1]) / 6)]
    return `${path} C${first} ${second} ${to}`
  }, `M${spots[0]}`)
}

const series = computed(() => [
  {
    name: 'Income',
    values: points.value.map(({ income }) => income),
    stroke: 'stroke-success',
    dot: 'border-success',
  },
  {
    name: 'Expense',
    values: points.value.map(({ expense }) => expense),
    stroke: 'stroke-error',
    dot: 'border-error',
  },
])
const expensePath = computed(() => smooth(points.value.map(({ expense }) => expense)))
</script>

<template>
  <OraCard variant="outlined" class="gap-4 p-6" aria-labelledby="trend-title">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="trend-title" class="text-title-medium font-semibold">Income &amp; expense trend</h2>
      <div class="flex gap-2 text-label-medium font-semibold">
        <span
          class="inline-flex h-7 items-center gap-1.5 rounded-full bg-success-container px-3 text-on-success-container"
        >
          <span class="size-2.5 rounded-full bg-success"></span>Income
        </span>
        <span
          class="inline-flex h-7 items-center gap-1.5 rounded-full bg-error-container px-3 text-on-error-container"
        >
          <span class="size-2.5 rounded-full bg-error"></span>Expense
        </span>
      </div>
    </div>

    <div class="grid grid-cols-[48px_minmax(0,1fr)] gap-x-3 pr-3">
      <div
        aria-hidden="true"
        class="flex h-55 flex-col items-end justify-between text-label-small text-on-surface-variant"
      >
        <span v-for="tick in ticks" :key="tick">{{ tick }}</span>
      </div>
      <div role="img" :aria-label="summary" class="relative h-55">
        <div class="absolute inset-0 flex flex-col justify-between">
          <div
            v-for="(tick, index) in ticks"
            :key="tick"
            class="border-t border-outline-variant"
            :class="index < ticks.length - 1 && 'border-dashed'"
          ></div>
        </div>
        <svg
          class="absolute inset-0 size-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          fill="none"
          aria-hidden="true"
        >
          <path :d="`${expensePath} L${x(last)},100 L0,100 Z`" class="fill-error opacity-8" />
          <path
            v-for="item in series"
            :key="item.name"
            :d="smooth(item.values)"
            :class="item.stroke"
            stroke-width="4"
            stroke-linecap="round"
            stroke-linejoin="round"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <template v-for="item in series" :key="item.name">
          <span
            v-for="(value, index) in item.values"
            :key="index"
            :title="`${item.name} ${trend.labels[index]}: ${formatRupiah(value)}`"
            class="absolute -translate-1/2 rounded-full border-3 bg-surface-container-lowest"
            :class="[item.dot, index === last ? 'size-4.5' : 'size-3']"
            :style="{ left: `${x(index)}%`, top: `${y(value)}%` }"
          ></span>
        </template>
        <span
          class="absolute -top-2 right-0 inline-flex h-7 translate-x-3 items-center rounded-full bg-inverse-surface px-3 text-label-medium font-semibold whitespace-nowrap text-inverse-on-surface"
        >
          {{ badge }}
        </span>
      </div>
      <span></span>
      <div
        aria-hidden="true"
        class="flex justify-between pt-2.5 text-body-small text-on-surface-variant"
      >
        <!-- Without a width of its own each label is centered under its point. -->
        <span
          v-for="(label, index) in trend.labels"
          :key="label"
          class="flex w-0 justify-center whitespace-nowrap"
          :class="[
            index === last && 'font-bold text-on-surface',
            trend.labels.length > 6 && index % 2 && 'max-sm:invisible',
          ]"
        >
          {{ label }}
        </span>
      </div>
    </div>
    <p v-if="trend.uncounted" class="text-body-small text-on-surface-variant">
      {{ trend.uncounted }}.
    </p>
  </OraCard>
</template>
