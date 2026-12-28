<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraTag from '@/core/designsystem/tag/OraTag.vue'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import IconTransactions from '@/core/designsystem/icons/IconTransactions.vue'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import FamilyIcon from '@/core/designsystem/family-icon/FamilyIcon.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'
import { formatDayMonth } from '@/core/common/date'
import {
  rowNotes,
  type TransactionEntry,
  tagOf,
} from '@/features/transaction/presentation/transactionEntry'
import UnsyncedTag from '@/features/transaction/presentation/components/UnsyncedTag.vue'
import type { ScopeStatus } from '@/features/transaction/presentation/stores/transactions'

const props = defineProps<{
  transactions: TransactionEntry[]
  status: ScopeStatus
  /** Last year's, which would fill up the list, could not be read. */
  incomplete?: boolean
}>()
defineEmits<{ open: [id: string]; retry: [] }>()

const transactionForm = useTransactionFormStore()
/** What only this device has is there also when the others cannot be read. */
const rows = computed(() =>
  props.status === 'error'
    ? props.transactions.filter((transaction) => transaction.unsynced)
    : props.transactions,
)
</script>

<template>
  <OraCard
    class="gap-3.5 px-2 pt-6 pb-2 max-sm:-mx-4 max-sm:rounded-b-none max-sm:px-4 max-sm:pb-24 sm:px-4 sm:pb-4"
    aria-labelledby="recent-title"
  >
    <div class="flex flex-wrap items-center justify-between gap-3 px-2">
      <h2 id="recent-title" class="text-title-large font-medium">Recent transactions</h2>
      <OraButton
        v-if="status === 'ready' && transactions.length"
        :as="RouterLink"
        :to="{ name: 'transactions' }"
        variant="tonal"
        class="max-sm:bg-transparent! max-sm:text-primary! max-sm:[&>svg]:hidden"
      >
        View all
        <IconChevronRight />
      </OraButton>
    </div>

    <div
      v-if="status !== 'ready'"
      class="flex min-h-30 flex-col items-center justify-center gap-3 rounded-list-outer bg-surface-container-lowest p-7"
    >
      <template v-if="status === 'error'">
        <span role="alert" class="text-body-medium text-on-surface-variant">
          Couldn't load your transactions
        </span>
        <OraButton variant="tonal" @click="$emit('retry')">Retry</OraButton>
      </template>
      <OraLoadingIndicator v-else label="Loading transactions" />
    </div>
    <OraList v-if="status === 'ready' && !rows.length">
      <li class="list-none rounded-list-outer bg-surface-container-lowest">
        <OraEmptyState
          title="No transactions yet"
          description="Your income and spending will show up here."
        >
          <template #icon><IconTransactions /></template>
          <OraButton size="s" @click="transactionForm.open()">
            <IconPlus />
            Add transaction
          </OraButton>
        </OraEmptyState>
      </li>
    </OraList>
    <OraList v-if="status !== 'loading' && rows.length">
      <OraListItem
        v-for="transaction in rows"
        :key="transaction.id"
        as="button"
        aria-haspopup="dialog"
        @click="$emit('open', transaction.id)"
      >
        <template #leading>
          <CategoryIcon :category="transaction.category" :src="transaction.iconUrl" />
        </template>
        <template #headline>{{ transaction.categoryName }}</template>
        <template #supporting>
          <span class="max-sm:basis-full">
            {{
              [rowNotes(transaction), formatDayMonth(transaction.date)].filter(Boolean).join(' · ')
            }}
          </span>
          <OraTag>{{ transaction.wallet }}</OraTag>
          <FamilyIcon v-if="transaction.family" />
          <UnsyncedTag v-if="tagOf(transaction)" :state="tagOf(transaction)!" />
        </template>
        <template #trailing>
          <span
            v-if="!transaction.unreadable"
            class="text-[16px] leading-6 font-bold whitespace-nowrap tabular-nums max-sm:text-[15px]"
            :class="
              transaction.transfer
                ? 'text-on-surface'
                : transaction.amount < 0
                  ? 'text-error'
                  : 'text-success'
            "
          >
            {{
              transaction.transfer
                ? formatRupiah(Math.abs(transaction.amount))
                : formatSignedRupiah(transaction.amount)
            }}
          </span>
        </template>
      </OraListItem>
    </OraList>
    <div v-if="incomplete" class="flex flex-wrap items-center justify-between gap-3 px-2">
      <span role="alert" class="text-body-medium text-on-surface-variant">
        Couldn't load last year's transactions
      </span>
      <OraButton variant="tonal" size="s" @click="$emit('retry')">Retry</OraButton>
    </div>
  </OraCard>
</template>
