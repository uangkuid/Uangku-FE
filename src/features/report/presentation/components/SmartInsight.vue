<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconLightbulb from '@/core/designsystem/icons/IconLightbulb.vue'
import IconLock from '@/core/designsystem/icons/IconLock.vue'
import ShapeScallop from '@/core/designsystem/shapes/ShapeScallop.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import { formatPercent } from '@/core/common/percent'
import { formatRupiah } from '@/core/common/rupiah'
import { changeOf, largestRise, type Report } from '../report'

const props = defineProps<{ report: Report }>()

defineEmits<{
  /** The transactions screen is about to open: narrow it to this category's expenses. */
  filter: [category: string]
}>()

const top = computed(() => props.report.rows.expense.category[0])
/** How the largest category moved: `8% lower`, `35% higher` or, within half a percent, `same`. */
const topMove = computed(() => {
  if (!props.report.comparable || !top.value?.before) return null
  const change = changeOf('expense', top.value.amount, top.value.before)!
  if (change.trend === 'flat') return 'same'
  return `${change.text.slice(2)} ${change.trend === 'good' ? 'lower' : 'higher'}`
})

const risen = computed(() =>
  props.report.comparable ? largestRise(props.report.rows.expense.category) : null,
)
const rise = computed(() => {
  const row = risen.value
  if (!row) return null
  const { income, net } = props.report.totals
  const extra = row.amount - row.before
  const rate = income ? ((net + extra) / income) * 100 : 0
  return {
    category: row.key,
    text: `${row.key} went up ${changeOf('expense', row.amount, row.before)!.text.slice(2)}, or ${formatRupiah(extra)}, from ${props.report.before.name}.`,
    // Only when it says something to look forward to.
    saving: rate >= 1 ? `Without that rise your savings rate would be ${formatPercent(rate)}.` : '',
  }
})
</script>

<template>
  <section
    v-if="top"
    aria-labelledby="insight-title"
    class="relative flex flex-wrap items-center gap-6 overflow-hidden rounded-card bg-secondary-container px-7 py-6 text-on-secondary-container max-sm:gap-3 max-sm:p-5"
  >
    <ShapeScallop
      class="absolute -top-17.5 -right-15 size-55 text-primary-container opacity-35 origin-[50%_43%] animate-shape-spin motion-reduce:animate-none"
    />
    <span class="relative flex size-16 flex-none items-center justify-center">
      <ShapeScallop
        class="absolute inset-0 size-16 text-primary origin-[50%_43%] animate-shape-spin motion-reduce:animate-none"
      />
      <IconLightbulb class="relative size-7 text-on-primary" />
    </span>
    <div class="relative flex flex-[2_1_360px] flex-col gap-1.5">
      <div class="flex flex-wrap items-center gap-2">
        <h2 id="insight-title" class="text-title-medium font-semibold">Smart insight</h2>
        <span
          class="inline-flex h-6 items-center gap-1 rounded-full bg-surface-container-lowest px-2.5 text-label-small font-semibold text-on-surface max-sm:tracking-normal"
        >
          <IconLock class="size-3" stroke-width="2.4" />
          Calculated on your device
        </span>
      </div>
      <p class="text-body-large">
        {{ top.key }} is your biggest spend at <b>{{ formatRupiah(top.amount) }}</b> ({{
          formatPercent(top.percent)
        }}
        of expenses)<template v-if="topMove === 'same'"
          >, about the same as in {{ report.before.name }}</template
        ><template v-else-if="topMove"
          >, <b>{{ topMove }}</b> than in {{ report.before.name }}</template
        >.
      </p>
    </div>
    <div
      v-if="rise"
      class="relative flex flex-[1_1_260px] flex-col gap-2.5 rounded-list-outer bg-surface-container-lowest px-5 py-4 text-on-surface"
    >
      <span class="text-title-small font-semibold">Worth a look</span>
      <span class="text-body-medium text-on-surface-variant">
        {{ rise.text }} {{ rise.saving }}
      </span>
      <OraButton
        :as="RouterLink"
        :to="{ name: 'transactions' }"
        class="self-start"
        @click="$emit('filter', rise.category)"
      >
        See {{ rise.category }}
        <IconChevronRight />
      </OraButton>
    </div>
  </section>
</template>
