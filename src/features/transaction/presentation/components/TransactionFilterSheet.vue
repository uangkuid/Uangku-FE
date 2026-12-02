<script setup lang="ts">
import { computed, reactive } from 'vue'
import IconSearch from '@/core/designsystem/icons/IconSearch.vue'
import DateRangeFilter from '@/features/transaction/presentation/components/DateRangeFilter.vue'
import FilterChecklist from '@/features/transaction/presentation/components/FilterChecklist.vue'
import FilterSection from '@/features/transaction/presentation/components/FilterSection.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { newTransactionData } from '@/features/transaction/data/prototype/newTransaction'
import {
  describeSelection,
  filterTypes,
  formatDateRange,
  noFilters,
  useTransactionFiltersStore,
  type TransactionFilters,
} from '@/features/transaction/presentation/stores/transactionFilters'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'

const emit = defineEmits<{
  close: []
  search: [filters: TransactionFilters]
}>()

const store = useTransactionFiltersStore()
const categoryStore = useCategoriesStore()
void categoryStore.load()
const walletStore = useWalletsStore()
void walletStore.load()

/** Edited here and applied only by "Search". */
const draft = reactive<TransactionFilters>({
  ...store.applied,
  types: [...store.applied.types],
  wallets: [...store.applied.wallets],
  categories: [...store.applied.categories],
})
const open = reactive({ date: true, types: false, wallets: false, categories: false })

/** A refresh of the list must not hide a ticked box, which "Search" would still apply. */
const categoryOptions = computed(() => store.categoryOptionsFor(draft.categories))

const summaries = computed(() => ({
  date:
    draft.from && !draft.to
      ? `${formatDateRange(draft)} – pick an end date`
      : formatDateRange(draft),
  types: describeSelection(draft.types, filterTypes),
  wallets: describeSelection(draft.wallets, store.walletOptions),
  categories: describeSelection(
    draft.categories,
    categoryOptions.value,
    store.categoryTotal(draft.categories),
  ),
}))

const activeCount = computed(() => Object.values(summaries.value).filter(Boolean).length)

function reset() {
  delete draft.from
  delete draft.to
  Object.assign(draft, noFilters())
}
</script>

<template>
  <OraModalSheet title="Filter" overline="Transactions" @close="emit('close')">
    <template #title-end>
      <span
        v-if="activeCount"
        role="status"
        class="inline-flex h-6 items-center rounded-full bg-primary px-2.5 text-label-medium font-semibold text-on-primary"
      >
        {{ activeCount }} active
      </span>
    </template>

    <div class="flex flex-col gap-2 px-4 pt-2 pb-6">
      <FilterSection
        v-model:open="open.date"
        title="Date"
        :summary="summaries.date"
        placeholder="Any time"
      >
        <DateRangeFilter
          v-model:from="draft.from"
          v-model:to="draft.to"
          :today="newTransactionData.today"
        />
      </FilterSection>
      <FilterSection
        v-model:open="open.types"
        title="Transaction Type"
        :summary="summaries.types"
        placeholder="All types"
      >
        <FilterChecklist v-model="draft.types" label="Transaction type" :options="filterTypes" />
      </FilterSection>
      <FilterSection
        v-model:open="open.wallets"
        title="Wallet"
        :summary="summaries.wallets"
        placeholder="All wallets"
      >
        <FilterChecklist
          v-if="walletStore.status === 'ready'"
          v-model="draft.wallets"
          label="Wallet"
          :options="store.walletOptions"
        />
        <div v-else class="flex min-h-24 flex-col items-center justify-center gap-2 p-4">
          <template v-if="walletStore.status === 'error'">
            <span role="alert" class="text-body-medium text-on-surface-variant">
              Couldn't load wallets
            </span>
            <OraButton variant="tonal" @click="walletStore.load()">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading wallets" />
        </div>
      </FilterSection>
      <FilterSection
        v-model:open="open.categories"
        title="Category"
        :summary="summaries.categories"
        placeholder="All categories"
      >
        <!-- Not before the list arrives: "Select All" of nothing would show as checked. -->
        <FilterChecklist
          v-if="categoryStore.status === 'ready'"
          v-model="draft.categories"
          label="Category"
          two-columns
          :options="categoryOptions"
        />
        <div v-else class="flex min-h-24 flex-col items-center justify-center gap-2 p-4">
          <template v-if="categoryStore.status === 'error'">
            <span role="alert" class="text-body-medium text-on-surface-variant">
              Couldn't load categories
            </span>
            <OraButton variant="tonal" @click="categoryStore.load()">Retry</OraButton>
          </template>
          <OraLoadingIndicator v-else label="Loading categories" />
        </div>
      </FilterSection>
    </div>

    <template #footer>
      <footer class="flex gap-3 bg-surface-container px-6 pt-4 pb-6">
        <OraButton variant="outlined" size="m" class="flex-1!" @click="reset">Reset</OraButton>
        <OraButton size="m" class="flex-[1.4]!" @click="emit('search', draft)">
          <IconSearch />
          Search
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
