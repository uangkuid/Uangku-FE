<script setup lang="ts">
import { RouterLink } from 'vue-router'
import IconChevronRight from '@/components/icons/IconChevronRight.vue'
import OraButton from '@/components/ui/button/OraButton.vue'
import OraCard from '@/components/ui/card/OraCard.vue'
import OraList from '@/components/ui/list/OraList.vue'
import OraListItem from '@/components/ui/list/OraListItem.vue'
import OraTag from '@/components/ui/tag/OraTag.vue'
import CategoryIcon from '@/components/ui/category-icon/CategoryIcon.vue'
import FamilyIcon from '@/components/ui/family-icon/FamilyIcon.vue'
import type { Transaction } from '@/data/home'
import { formatSignedRupiah } from '@/utils/rupiah'

defineProps<{ transactions: Transaction[] }>()
</script>

<template>
  <OraCard
    class="gap-3.5 px-2 pt-6 pb-2 max-sm:-mx-4 max-sm:px-4 max-sm:pb-4 sm:px-4 sm:pb-4"
    aria-labelledby="recent-title"
  >
    <div class="flex flex-wrap items-center justify-between gap-3 px-2">
      <h2 id="recent-title" class="text-title-large font-medium">Recent transactions</h2>
      <OraButton
        :as="RouterLink"
        :to="{ name: 'transactions' }"
        variant="tonal"
        class="max-sm:bg-transparent! max-sm:text-primary! max-sm:[&>svg]:hidden"
      >
        View all
        <IconChevronRight />
      </OraButton>
    </div>

    <OraList>
      <OraListItem
        v-for="(transaction, index) in transactions"
        :key="index"
        :as="RouterLink"
        :to="{ name: 'transactions' }"
      >
        <template #leading>
          <CategoryIcon :category="transaction.category" />
        </template>
        <template #headline>{{ transaction.categoryName }}</template>
        <template #supporting>
          <span class="max-sm:basis-full">{{ transaction.notes }} · {{ transaction.date }}</span>
          <OraTag>{{ transaction.wallet }}</OraTag>
          <FamilyIcon v-if="transaction.family" />
        </template>
        <template #trailing>
          <span
            class="text-[16px] leading-6 font-bold whitespace-nowrap tabular-nums max-sm:text-[15px]"
            :class="transaction.amount < 0 ? 'text-error' : 'text-success'"
          >
            {{ formatSignedRupiah(transaction.amount) }}
          </span>
        </template>
      </OraListItem>
    </OraList>
  </OraCard>
</template>
