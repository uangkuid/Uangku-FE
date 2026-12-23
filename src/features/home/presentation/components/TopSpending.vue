<script setup lang="ts">
import { RouterLink } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import IconReport from '@/core/designsystem/icons/IconReport.vue'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraLinearProgress from '@/core/designsystem/linear-progress/OraLinearProgress.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import type { SpendingCategory } from '../monthSummary'
import { formatRupiah } from '@/core/common/rupiah'

defineProps<{
  /** Sorted from the largest share to the smallest. Null while they are not read yet, or could not be. */
  categories: SpendingCategory[] | null
  failed?: boolean
  /** Says how many transactions the amounts leave out; empty when they have them all. */
  uncounted?: string
}>()

/** A small share still shows as something. */
const percentText = (percent: number) => (percent < 1 ? '<1%' : `${Math.round(percent)}%`)

const BAR_COLORS = ['bg-primary', 'bg-logo-blue', 'bg-tertiary']
</script>

<template>
  <OraCard variant="outlined" class="gap-4.5 p-5 sm:p-6" aria-labelledby="top-title">
    <div class="flex flex-col gap-1">
      <h2 id="top-title" class="text-title-large font-medium">Where it went</h2>
      <p class="text-body-medium text-on-surface-variant">Top spending this month.</p>
    </div>

    <p v-if="failed" class="text-body-medium text-on-surface-variant">
      Your spending couldn't be loaded.
    </p>
    <div v-else-if="!categories" class="flex min-h-30 items-center justify-center">
      <OraLoadingIndicator label="Loading your spending" />
    </div>
    <OraEmptyState
      v-else-if="!categories.length"
      :title="uncounted ? 'No spending to show' : 'No spending yet'"
      :description="
        uncounted ? `${uncounted}.` : 'Your top categories appear after your first expense.'
      "
    >
      <template #icon><IconReport /></template>
    </OraEmptyState>
    <ul v-else class="flex flex-col gap-4">
      <li v-for="(item, index) in categories" :key="item.name" class="flex flex-col gap-2">
        <div class="flex items-center gap-2.5">
          <CategoryIcon :category="item.category" :src="item.iconUrl" />
          <span class="min-w-0 flex-1 text-[14px] leading-5 font-semibold">{{ item.name }}</span>
          <span class="text-[14px] leading-5 font-bold tabular-nums">
            {{ formatRupiah(item.amount) }}
          </span>
        </div>
        <div class="flex items-center gap-2.5">
          <OraLinearProgress
            class="flex-1"
            :value="item.percent"
            :label="`${item.name} share of spending`"
            :thickness="12"
            :indicator-class="BAR_COLORS[index % BAR_COLORS.length]"
            track-class="bg-surface-container-high"
          />
          <span class="w-9 text-right text-[12px] font-semibold text-on-surface-variant">
            {{ percentText(item.percent) }}
          </span>
        </div>
      </li>
    </ul>

    <!-- A phone has the report in its bottom navigation. -->
    <OraButton
      v-if="categories?.length"
      :as="RouterLink"
      :to="{ name: 'report' }"
      class="self-start max-sm:hidden"
    >
      Open report
      <IconChevronRight />
    </OraButton>
  </OraCard>
</template>
