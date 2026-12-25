<script setup lang="ts">
import { computed } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraCircularProgress from '@/core/designsystem/circular-progress/OraCircularProgress.vue'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'
import type { MonthSummary } from '../monthSummary'

const props = defineProps<{
  month: string
  /** Null while the month is not read yet, or could not be. */
  summary: MonthSummary | null
  failed?: boolean
}>()
defineEmits<{ retry: [] }>()

const empty = computed(() => !props.summary?.income && !props.summary?.spending)
const description = computed(() => {
  if (props.failed) return "This month couldn't be loaded."
  if (!props.summary) return 'Adding up this month…'
  if (props.summary.uncounted) return `${props.summary.uncounted}.`
  return empty.value ? 'Nothing recorded this month yet.' : 'Income and spending this month.'
})

const amount = (value?: number) => (value === undefined ? 'Rp –' : formatRupiah(value))
const left = computed(() => (props.summary ? props.summary.income - props.summary.spending : 0))

/** Spending without any income fills the ring, though there is nothing to be a share of. */
const ring = computed(() =>
  Math.min(props.summary?.spentPercent ?? (props.summary?.spending ? 100 : 0), 100),
)
const percentText = computed(() => {
  if (!props.summary) return '–'
  const percent = props.summary.spentPercent ?? (empty.value ? 0 : null)
  if (percent === null) return '–'
  if (percent > 999) return '>999%'
  return `${percent.toLocaleString('id-ID', { maximumFractionDigits: percent < 100 ? 1 : 0 })}%`
})
const ringLabel = computed(() =>
  percentText.value === '–' ? 'No share of income to show' : `${percentText.value} of income spent`,
)
</script>

<template>
  <OraCard variant="tertiary" class="gap-4.5 p-5 sm:p-7" aria-labelledby="month-title">
    <div class="flex flex-col gap-1">
      <h2 id="month-title" class="text-title-medium font-semibold">{{ month }} so far</h2>
      <p class="text-body-medium">
        {{ description }}
      </p>
      <OraButton v-if="failed" variant="outlined" class="self-start" @click="$emit('retry')">
        Retry
      </OraButton>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-4">
      <dl class="flex flex-col gap-2.5">
        <div class="flex flex-col gap-0.5">
          <dt class="text-[12px] leading-4 font-medium">Income</dt>
          <dd class="font-display text-[20px] leading-7 font-bold text-success tabular-nums">
            {{ amount(summary?.income) }}
          </dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-[12px] leading-4 font-medium">Spending</dt>
          <dd class="font-display text-[20px] leading-7 font-bold text-error tabular-nums">
            {{ amount(summary?.spending) }}
          </dd>
        </div>
      </dl>

      <OraCircularProgress
        :value="ring"
        :label="ringLabel"
        :size="124"
        :thickness="12"
        :gap="6"
        wavy
        :amplitude="4"
        :wavelength="22"
        indicator-class="stroke-error"
        :track-class="empty ? 'stroke-surface-container-lowest' : 'stroke-success'"
      >
        <span class="font-display text-[20px] leading-6.5 font-bold">{{ percentText }}</span>
        <span class="text-[11px] leading-3.5">spent</span>
      </OraCircularProgress>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-x-3 rounded-corner-lg-inc bg-surface-container-lowest px-4 py-3 text-on-surface"
    >
      <span class="text-[13px] leading-4.5 font-medium">Left to use</span>
      <span class="text-[16px] leading-6 font-bold tabular-nums">
        {{ !summary ? 'Rp –' : left < 0 ? formatSignedRupiah(left) : formatRupiah(left) }}
      </span>
    </div>
  </OraCard>
</template>
