<script setup lang="ts">
import OraCard from '@/core/designsystem/card/OraCard.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import { reportData } from '@/features/report/data/prototype/report'
import { formatRupiah } from '@/core/common/rupiah'
import { useTransactionDetailStore } from '@/core/layout/transactionDetail'

const transactionDetail = useTransactionDetailStore()

type Biggest = (typeof reportData.biggest)[number]

/** The prototype's meta reads `Category · Wallet`. */
function openDetail(item: Biggest) {
  const [categoryName = '', wallet = ''] = item.meta.split(' · ')
  transactionDetail.open({
    id: `report-${item.title}`,
    category: item.category,
    categoryName,
    notes: item.title,
    date: item.date,
    wallet,
    family: item.family,
    amount: -item.amount,
  })
}
</script>

<template>
  <OraCard variant="outlined" class="gap-2 px-4 pt-6 pb-4" aria-labelledby="biggest-title">
    <h2 id="biggest-title" class="px-2 pb-2 text-title-medium font-semibold">Biggest expenses</h2>
    <ol class="flex flex-col gap-0.5">
      <li v-for="(item, index) in reportData.biggest" :key="item.title">
        <button
          type="button"
          aria-haspopup="dialog"
          @click="openDetail(item)"
          class="state-layer focus-ring grid w-full text-left grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-corner-lg px-2 py-3"
        >
          <span
            class="flex size-6 items-center justify-center rounded-corner-sm text-body-small font-bold"
            :class="index === 0 ? 'bg-primary text-on-primary' : 'bg-surface-container-high'"
          >
            {{ index + 1 }}
          </span>
          <CategoryIcon :category="item.category" />
          <span class="flex min-w-0 flex-col gap-0.5">
            <span class="text-[14px] leading-5 font-medium">{{ item.title }}</span>
            <span class="flex items-center gap-1.5 text-body-small text-on-surface-variant">
              {{ item.meta }}
              <FamilyIcon v-if="item.family" />
            </span>
          </span>
          <span
            class="text-[14px] leading-5 font-semibold whitespace-nowrap text-error tabular-nums"
          >
            {{ formatRupiah(item.amount) }}
          </span>
        </button>
      </li>
    </ol>
  </OraCard>
</template>
