<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import OraEmptyState from '@/core/designsystem/empty-state/OraEmptyState.vue'
import IconPlus from '@/core/designsystem/icons/IconPlus.vue'
import IconWallet from '@/core/designsystem/icons/IconWallet.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import OraOverlay from '@/core/designsystem/overlay/OraOverlay.vue'
import OraSearchField from '@/core/designsystem/search-field/OraSearchField.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import { useOverlay } from '@/core/designsystem/shared/useOverlay'
import type { Category, SubCategory } from '@/core/model'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import SubCategoryFormSheet from './SubCategoryFormSheet.vue'

const props = defineProps<{ category: Category }>()

const emit = defineEmits<{
  close: []
  /** How many sheets are stacked over this one. */
  stacked: [count: number]
}>()

const store = useCategoriesStore()
void store.loadSubCategories(props.category.id)
const subCategories = computed(() => store.subCategoriesOf(props.category.id))

const query = ref('')
const rows = computed(() => {
  const wanted = query.value.trim().toLowerCase()
  return subCategories.value.items.filter(({ name }) => name.toLowerCase().includes(wanted))
})

// Null opens the form for a new one.
const form = useOverlay<SubCategory | null>(() => store.savingSubCategory)
watchEffect(() => emit('stacked', form.isOpen ? 1 : 0))
</script>

<!--
  `Popup — Sub category`: the user's own subcategories of one category, stacked over the category
  list. There is no design for deleting one, so there is no way to yet.
-->
<template>
  <OraModalSheet
    :title="category.name"
    overline="My Account · Category"
    :covered="form.isOpen"
    :receded="form.isOpen"
    @close="emit('close')"
  >
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
      :class="form.isOpen && 'opacity-0'"
    ></span>

    <div class="flex flex-col gap-3 px-7 pt-2 pb-6">
      <OraSearchField v-model="query" label="Search sub categories" placeholder="Search" />
      <h3 class="text-title-medium font-semibold">Sub Category</h3>

      <template v-if="subCategories.status === 'ready'">
        <ul v-if="rows.length" aria-label="Sub categories" class="flex flex-col gap-0.5">
          <li v-for="subCategory in rows" :key="subCategory.id">
            <button
              type="button"
              aria-haspopup="dialog"
              class="state-layer focus-ring transition-morph flex h-14 w-full cursor-pointer items-center gap-4 rounded-corner-lg pr-4 pl-3 text-left text-body-large active:rounded-corner-md"
              @click="form.open(subCategory)"
            >
              <CategoryIcon :category="categoryKeyFor(category.name)" :src="category.iconUrl" />
              <span class="min-w-0 flex-1 truncate">{{ subCategory.name }}</span>
            </button>
          </li>
        </ul>
        <p
          v-else-if="subCategories.items.length"
          role="status"
          class="py-6 text-center text-body-medium text-on-surface-variant"
        >
          No sub category matches your search.
        </p>
        <div v-else class="rounded-corner-xl bg-surface-container-lowest">
          <OraEmptyState title="No Data Yet" description="Your sub category will appear here">
            <template #icon><IconWallet /></template>
          </OraEmptyState>
        </div>
      </template>
      <div
        v-else-if="subCategories.status === 'error'"
        class="flex flex-col items-center gap-3 py-6"
      >
        <p role="alert" class="text-body-medium text-error">Couldn’t load the sub categories.</p>
        <OraButton variant="tonal" size="s" @click="store.loadSubCategories(category.id)">
          Retry
        </OraButton>
      </div>
      <div v-else class="flex justify-center py-6">
        <OraLoadingIndicator label="Loading sub categories" />
      </div>
    </div>

    <template #footer>
      <footer class="flex px-6 pt-4 pb-6 *:flex-1">
        <!-- Without the list, a name that is already there could not be told. -->
        <OraButton
          size="m"
          aria-haspopup="dialog"
          :disabled="subCategories.status !== 'ready'"
          @click="form.open(null)"
        >
          <IconPlus class="size-6" />
          Sub Category
        </OraButton>
      </footer>
    </template>

    <OraOverlay>
      <SubCategoryFormSheet
        v-if="form.isOpen"
        :category="category"
        :sub-category="form.payload ?? undefined"
        @close="form.close()"
      />
    </OraOverlay>
  </OraModalSheet>
</template>
