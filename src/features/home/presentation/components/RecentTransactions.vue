<script setup lang="ts">
import { RouterLink } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraTag from '@/core/designsystem/tag/OraTag.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import type { Transaction } from '@/core/model'
import { formatSignedRupiah } from '@/core/common/rupiah'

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
