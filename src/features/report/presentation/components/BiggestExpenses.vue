<script setup lang="ts">
import IconReport from '@/core/designsystem/icons/IconReport.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import { formatRupiah } from '@/core/common/rupiah'
import type { TransactionEntry } from '@/features/transaction/presentation/transactionEntry'

defineProps<{
  /** The largest first. */
  entries: TransactionEntry[]
}>()

defineEmits<{ open: [id: string] }>()
</script>

<template>
  <OraCard variant="outlined" class="gap-2 px-4 pt-6 pb-4" aria-labelledby="biggest-title">
    <h2 id="biggest-title" class="px-2 pb-2 text-title-medium font-semibold">Biggest expenses</h2>
    <OraEmptyState
      v-if="!entries.length"
      title="No expenses"
      description="The largest ones of this period appear here."
    >
      <template #icon><IconReport /></template>
    </OraEmptyState>
    <ol v-else class="flex flex-col gap-0.5">
      <li v-for="(item, index) in entries" :key="item.id">
        <button
          type="button"
          aria-haspopup="dialog"
          class="state-layer focus-ring grid w-full grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-corner-lg px-2 py-3 text-left"
          @click="$emit('open', item.id)"
        >
          <span
            class="flex size-6 items-center justify-center rounded-corner-sm text-body-small font-bold"
            :class="index === 0 ? 'bg-primary text-on-primary' : 'bg-surface-container-high'"
          >
            {{ index + 1 }}
          </span>
          <CategoryIcon :category="item.category" :src="item.iconUrl" />
          <span class="flex min-w-0 flex-col gap-0.5">
            <span class="truncate text-[14px] leading-5 font-medium">
              {{ item.notes || item.categoryName }}
            </span>
            <span class="flex items-center gap-1.5 text-body-small text-on-surface-variant">
              <span class="min-w-0 truncate">{{ item.categoryName }} · {{ item.wallet }}</span>
              <FamilyIcon v-if="item.family" class="flex-none" />
            </span>
          </span>
          <span
            class="text-[14px] leading-5 font-semibold whitespace-nowrap text-error tabular-nums"
          >
            {{ formatRupiah(-item.amount) }}
          </span>
        </button>
      </li>
    </ol>
  </OraCard>
</template>
