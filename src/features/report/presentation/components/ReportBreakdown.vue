<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import IconReport from '@/core/designsystem/icons/IconReport.vue'
import type { CategoryType } from '@/core/model'
import { formatPercent } from '@/core/common/percent'
import { formatCompact, formatRupiah } from '@/core/common/rupiah'
import { changeOf, type ReportGroup, type ReportRow } from '../report'

/** A row with what to call it. */
export interface NamedRow extends ReportRow {
  name: string
  /** Initials, for wallets and members. */
  glyph?: string
  /** The transactions screen can be narrowed to it. */
  linked: boolean
}

const props = defineProps<{
  group: ReportGroup
  kind: CategoryType
  /** The largest first. */
  rows: NamedRow[]
  /** There is an earlier period to compare the rows with. */
  compared: boolean
}>()

defineEmits<{
  /** The transactions screen is about to open: narrow it to this row's. */
  filter: [row: NamedRow]
}>()

/** Slice colors in order: [the CSS variable of the donut, the matching background utility]. */
const colors = [
  ['--primary', 'bg-primary'],
  ['--logo-blue', 'bg-logo-blue'],
  ['--tertiary', 'bg-tertiary'],
  ['--inverse-primary', 'bg-inverse-primary'],
  ['--warning', 'bg-warning'],
] as const
/** For the rows after those, which the donut draws as one slice. */
const restColor = ['--outline', 'bg-outline'] as const

const trends = {
  good: 'bg-success-container text-on-success-container',
  bad: 'bg-error-container text-on-error-container',
  flat: 'bg-surface-container-high text-on-surface-variant',
}

const groupNames = {
  category: { one: 'category', many: 'categories' },
  wallet: { one: 'wallet', many: 'wallets' },
  member: { one: 'member', many: 'members' },
}

const details = computed(() =>
  props.rows.map((row, index) => ({
    ...row,
    color: colors[index] ?? restColor,
    change:
      props.group === 'category' && props.compared
        ? changeOf(props.kind, row.amount, row.before)
        : null,
  })),
)
/** One slice per color; a single row too many is drawn as itself. */
const slices = computed(() => {
  if (details.value.length <= colors.length + 1) return details.value
  const rest = details.value.slice(colors.length)
  return [
    ...details.value.slice(0, colors.length),
    {
      key: '',
      name: `${rest.length} more`,
      percent: rest.reduce((sum, row) => sum + row.percent, 0),
      color: restColor,
    },
  ]
})
const total = computed(() => props.rows.reduce((sum, row) => sum + row.amount, 0))
const kindName = computed(() => (props.kind === 'expense' ? 'Expense' : 'Income'))
const title = computed(() => `${kindName.value} by ${groupNames[props.group].one}`)

/** A conic gradient with a thin gap between the slices. */
const donut = computed(() => {
  let passed = 0
  const stops = slices.value.flatMap((row) => {
    const start = passed * 3.6
    passed += row.percent
    const end = passed * 3.6
    // The only slice has no neighbour, and a tiny one is not to be all gap.
    const gap = slices.value.length > 1 ? Math.min(2, (end - start) / 2) : 0
    return [
      `var(${row.color[0]}) ${start}deg ${end - gap}deg`,
      `var(--surface-container-lowest) ${end - gap}deg ${end}deg`,
    ]
  })
  return `conic-gradient(${stops.join(', ')})`
})

const donutLabel = computed(
  () =>
    `${title.value}: ${slices.value.map((row) => `${row.name} ${formatPercent(row.percent)}`).join(', ')}`,
)
</script>

<!-- Where the period's money came from or went, as a donut and its list. -->
<template>
  <OraCard v-if="!rows.length" class="gap-2 p-6" aria-labelledby="breakdown-title">
    <h2 id="breakdown-title" class="text-title-medium font-semibold">{{ title }}</h2>
    <OraEmptyState
      class="flex-1 justify-center"
      :title="kind === 'expense' ? 'No expenses' : 'No income'"
      description="Nothing of this kind was recorded in this period."
    >
      <template #icon><IconReport /></template>
    </OraEmptyState>
  </OraCard>
  <OraCard v-else class="flex-row! flex-wrap gap-2 p-2" aria-labelledby="breakdown-title">
    <div
      class="flex flex-[1_1_240px] flex-col items-center gap-5 rounded-list-outer bg-surface-container-lowest p-6"
    >
      <h2 id="breakdown-title" class="self-start text-title-medium font-semibold">{{ title }}</h2>
      <div
        role="img"
        :aria-label="donutLabel"
        class="relative size-52 rounded-full"
        :style="{ background: donut }"
      >
        <div
          class="absolute inset-7.5 flex flex-col items-center justify-center rounded-full bg-surface-container-lowest"
        >
          <span class="text-body-small text-on-surface-variant">Total</span>
          <span class="font-display text-title-large font-bold tabular-nums">
            Rp {{ formatCompact(total) }}
          </span>
          <span class="text-body-small text-on-surface-variant">
            {{ rows.length }} {{ groupNames[group][rows.length === 1 ? 'one' : 'many'] }}
          </span>
        </div>
      </div>
      <ul class="flex flex-col gap-2 self-stretch">
        <li v-for="row in slices" :key="row.key" class="flex items-center gap-2.5 text-[13px]">
          <span class="size-3 flex-none rounded-corner-xs" :class="row.color[1]"></span>
          <span class="min-w-0 flex-1 truncate">{{ row.name }}</span>
          <span class="font-semibold tabular-nums">{{ formatPercent(row.percent) }}</span>
        </li>
      </ul>
    </div>

    <div
      class="flex min-w-0 flex-[1.4_1_300px] flex-col rounded-list-outer bg-surface-container-lowest px-3 py-4"
    >
      <span class="px-3 pt-2 pb-3 text-title-small font-semibold">{{ kindName }} detail</span>
      <ul class="flex flex-col gap-0.5">
        <li v-for="row in details" :key="row.key">
          <component
            :is="row.linked ? RouterLink : 'div'"
            :to="row.linked ? { name: 'transactions' } : undefined"
            class="grid grid-cols-[auto_minmax(0,1fr)_auto_1.125rem] items-center gap-3.5 rounded-corner-lg p-3"
            :class="row.linked && 'state-layer focus-ring'"
            @click="row.linked && $emit('filter', row)"
          >
            <CategoryIcon v-if="!row.glyph" :category="row.category" :src="row.iconUrl" />
            <span
              v-else
              class="flex size-8 items-center justify-center rounded-corner-md text-[13px] font-bold text-on-primary"
              :class="row.color[1]"
            >
              {{ row.glyph }}
            </span>
            <span class="flex min-w-0 flex-col gap-0.5">
              <span class="truncate text-[15px] leading-5.5 font-medium">{{ row.name }}</span>
              <span class="flex items-center gap-2">
                <span class="text-body-small font-semibold text-on-surface-variant">
                  {{ formatPercent(row.percent) }}
                </span>
                <span
                  v-if="row.change"
                  class="inline-flex h-5 items-center rounded-full px-2 text-label-small font-semibold"
                  :class="trends[row.change.trend]"
                >
                  {{ row.change.text }}
                </span>
              </span>
            </span>
            <span
              class="text-[15px] leading-5.5 font-semibold whitespace-nowrap tabular-nums"
              :class="kind === 'expense' ? 'text-error' : 'text-success'"
            >
              {{ formatRupiah(row.amount) }}
            </span>
            <IconChevronRight v-if="row.linked" class="size-4.5" />
          </component>
        </li>
      </ul>
    </div>
  </OraCard>
</template>
