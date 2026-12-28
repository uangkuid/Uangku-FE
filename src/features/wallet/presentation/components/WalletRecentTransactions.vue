<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraCard from '@/core/designsystem/card/OraCard.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import OraList from '@/core/designsystem/list/OraList.vue'
import OraListItem from '@/core/designsystem/list/OraListItem.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { formatShortDate } from '@/core/common/date'
import { formatSignedRupiah } from '@/core/common/rupiah'
import UnsyncedTag from '@/features/transaction/presentation/components/UnsyncedTag.vue'
import type { ScopeStatus } from '@/features/transaction/presentation/stores/transactions'
import { tagOf, type TransactionEntry } from '@/features/transaction/presentation/transactionEntry'

const props = defineProps<{
  transactions: TransactionEntry[]
  status: ScopeStatus
  /** Last year's, which would fill up the list, could not be read. */
  incomplete?: boolean
  hidden?: boolean
}>()
defineEmits<{ open: [id: string]; retry: []; seeAll: [] }>()

/** What only this device has is there also when the others cannot be read. */
const rows = computed(() =>
  props.status === 'error'
    ? props.transactions.filter((transaction) => transaction.unsynced)
    : props.transactions,
)
</script>

<template>
  <OraCard class="gap-4 px-4 pt-6 pb-4 max-sm:px-2" aria-labelledby="last-title">
    <div class="flex items-start justify-between gap-3 px-2">
      <div class="flex flex-col gap-1">
        <h2 id="last-title" class="text-title-large font-semibold">Last Transactions</h2>
        <p class="text-body-medium text-on-surface-variant">The most recent ones in this wallet.</p>
      </div>
      <OraButton
        v-if="status === 'ready' && transactions.length"
        :as="RouterLink"
        :to="{ name: 'transactions' }"
        variant="tonal"
        @click="$emit('seeAll')"
      >
        See all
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
        <template #headline>
          <span class="block truncate max-sm:text-[14px]">{{ transaction.categoryName }}</span>
        </template>
        <template v-if="transaction.notes || tagOf(transaction)" #supporting>
          {{ transaction.notes }}
          <UnsyncedTag v-if="tagOf(transaction)" :state="tagOf(transaction)!" />
        </template>
        <template #trailing>
          <span class="flex flex-col gap-0.5">
            <span
              v-if="!transaction.unreadable"
              class="text-title-medium font-semibold whitespace-nowrap tabular-nums max-sm:text-label-large max-sm:font-semibold"
              :class="transaction.amount < 0 ? 'text-error' : 'text-success'"
            >
              {{ hidden ? 'Rp ••••' : formatSignedRupiah(transaction.amount) }}
            </span>
            <span class="text-label-small text-on-surface-variant">
              {{ formatShortDate(transaction.date) }}
            </span>
          </span>
        </template>
      </OraListItem>
    </OraList>
    <p
      v-else-if="status === 'ready'"
      class="rounded-list-outer bg-surface-container-lowest p-7 text-center text-body-medium text-on-surface-variant"
    >
      No recent transactions in this wallet.
    </p>
    <div v-if="incomplete" class="flex flex-wrap items-center justify-between gap-3 px-2">
      <span role="alert" class="text-body-medium text-on-surface-variant">
        Couldn't load last year's transactions
      </span>
      <OraButton variant="tonal" size="s" @click="$emit('retry')">Retry</OraButton>
    </div>
  </OraCard>
</template>
