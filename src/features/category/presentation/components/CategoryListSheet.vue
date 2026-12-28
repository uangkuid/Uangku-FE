<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraSearchField from '@/core/designsystem/search-field/OraSearchField.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import type { Category } from '@/core/model'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import SubCategorySheet from './SubCategorySheet.vue'

const emit = defineEmits<{
  close: []
  /** How many sheets are stacked over this one, for the sheet below to step back far enough. */
  stacked: [count: number]
}>()

const store = useCategoriesStore()
void store.load()

const query = ref('')
const rows = computed(() => {
  const wanted = query.value.trim().toLowerCase()
  // Two categories of different types can share a name, which alone tells them apart.
  const names = store.list.map(({ name }) => name)
  return store.list
    .filter(({ name }) => name.toLowerCase().includes(wanted))
    .map((category) => ({
      category,
      type:
        names.indexOf(category.name) === names.lastIndexOf(category.name)
          ? ''
          : category.type === 'income'
            ? 'Income'
            : 'Expense',
    }))
})

const subCategory = useOverlay<Category>()
/** Sheets stacked over the subcategories. */
const above = ref(0)
const stacked = computed(() => (subCategory.isOpen ? 1 + above.value : 0))
watchEffect(() => emit('stacked', stacked.value))
</script>

<!--
  `Popup — Category list`: every category, income first, stacked over My Account. Orata's admins
  manage them, so a row only leads to the user's own subcategories of it.
-->
<template>
  <OraModalSheet
    title="Category"
    overline="My Account"
    :covered="subCategory.isOpen"
    :receded="stacked"
    @close="emit('close')"
  >
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
      :class="subCategory.isOpen && 'opacity-0'"
    ></span>

    <div class="flex flex-col gap-3 px-7 pt-2 pb-6">
      <OraSearchField v-model="query" label="Search categories" placeholder="Search" />

      <div v-if="store.status === 'ready'">
        <ul v-if="rows.length" aria-label="Categories" class="flex flex-col gap-0.5">
          <li v-for="{ category, type } in rows" :key="category.id">
            <button
              type="button"
              aria-haspopup="dialog"
              class="state-layer focus-ring transition-morph flex h-14 w-full cursor-pointer items-center gap-4 rounded-corner-lg pr-4 pl-3 text-left text-body-large active:rounded-corner-md"
              @click="subCategory.open(category)"
            >
              <CategoryIcon :category="categoryKeyFor(category.name)" :src="category.iconUrl" />
              <span class="min-w-0 flex-1 truncate">{{ category.name }}</span>
              <span v-if="type" class="text-body-small text-on-surface-variant">{{ type }}</span>
              <IconChevronRight class="size-6 flex-none text-on-surface-variant" />
            </button>
          </li>
        </ul>
        <p v-else role="status" class="py-6 text-center text-body-medium text-on-surface-variant">
          No category matches your search.
        </p>
      </div>
      <div v-else-if="store.status === 'error'" class="flex flex-col items-center gap-3 py-6">
        <p role="alert" class="text-body-medium text-error">Couldn’t load the categories.</p>
        <OraButton variant="tonal" size="s" @click="store.load()">Retry</OraButton>
      </div>
      <div v-else class="flex justify-center py-6">
        <OraLoadingIndicator label="Loading categories" />
      </div>
    </div>

    <OraOverlay>
      <SubCategorySheet
        v-if="subCategory.isOpen && subCategory.payload"
        :category="subCategory.payload"
        @close="subCategory.close()"
        @stacked="above = $event"
      />
    </OraOverlay>
  </OraModalSheet>
</template>
