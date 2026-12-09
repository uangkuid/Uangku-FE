<script setup lang="ts">
import { computed, nextTick, reactive, useId, useTemplateRef, watch } from 'vue'
import IconCheck from '@/core/designsystem/icons/IconCheck.vue'
import IconChevronDown from '@/core/designsystem/icons/IconChevronDown.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraIconButton from '@/core/designsystem/icon-button/OraIconButton.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import type { Category } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import {
  useCategoriesStore,
  type LoadStatus,
} from '@/features/category/presentation/stores/categories'
import { categoryChoice, type CategoryChoice } from './categories'

const props = defineProps<{
  open: boolean
  /** "Expense" or "Income". */
  typeName: string
  categories: Category[]
  /** Key of the picked category. */
  selected?: string
}>()

const emit = defineEmits<{
  select: [choice: CategoryChoice]
  close: []
}>()

const titleId = useId()
const list = useTemplateRef('list')

const store = useCategoriesStore()

/** Categories whose subcategories show. */
const expanded = reactive(new Set<string>())
// Another user's subcategories are not read yet, so the categories close.
const session = useSessionStore()
watch(
  () => session.user?.id,
  () => expanded.clear(),
)

/** Subcategories are read when a category is first opened. */
function toggle(categoryId: string) {
  if (expanded.delete(categoryId)) return
  expanded.add(categoryId)
  void store.loadSubCategories(categoryId)
}

/** A category or subcategory to pick, or what stands in for an open category's subcategories. */
type Row =
  | {
      kind: 'choice'
      key: string
      choice: CategoryChoice
      /** Whether it is a subcategory. */
      child: boolean
      open: boolean
    }
  | { kind: 'note'; key: string; category: Category; status: LoadStatus }

const rows = computed(() =>
  props.categories.flatMap((category): Row[] => {
    const open = expanded.has(category.id)
    const choice = categoryChoice(category)
    const parent: Row = { kind: 'choice', key: choice.key, choice, child: false, open }
    if (!open) return [parent]

    const { status, items } = store.subCategoriesOf(category.id)
    if (!items.length) {
      return [parent, { kind: 'note', key: `${category.id}/note`, category, status }]
    }
    const children = items.map((subCategory): Row => {
      const child = categoryChoice(category, subCategory)
      return { kind: 'choice', key: child.key, choice: child, child: true, open: false }
    })
    return [parent, ...children]
  }),
)

// Focus moves into the sheet when it opens, and back to where it was when it closes.
let opener: HTMLElement | null = null
watch(
  () => props.open,
  async (open) => {
    if (open) opener = document.activeElement as HTMLElement | null
    await nextTick()
    if (!open) return opener?.focus({ preventScroll: true })
    const target =
      list.value?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      list.value?.querySelector<HTMLElement>('[aria-pressed]')
    target?.focus({ preventScroll: true })
  },
  { immediate: true },
)
</script>

<!-- The second level of the sheet stack: every category, with its subcategories. -->
<template>
  <OraSheet
    :title-id="titleId"
    title="Category"
    :overline="`New transaction · ${typeName}`"
    :inert="!open || undefined"
    class="z-10 w-[min(460px,calc(100%-32px))] max-sm:max-h-[calc(100%-64px)]! max-sm:sheet-leaving:translate-y-full sm:sheet-leaving:translate-x-[calc(100%+32px)]"
    :class="
      open
        ? '[transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial)]'
        : 'invisible max-sm:translate-y-full sm:translate-x-[calc(100%+32px)] [transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial),visibility_0s_linear_500ms]'
    "
    @dismiss="emit('close')"
  >
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
    ></span>

    <ul
      ref="list"
      :aria-label="`${typeName} categories`"
      class="flex flex-col gap-0.5 px-4 pt-1 pb-4"
    >
      <li
        v-for="row in rows"
        :key="row.key"
        class="flex items-center gap-1"
        :class="(row.kind === 'note' || row.child) && 'pl-11'"
      >
        <template v-if="row.kind === 'choice'">
          <button
            type="button"
            :aria-pressed="row.key === selected"
            class="state-layer focus-ring transition-morph flex h-14 min-w-0 flex-1 cursor-pointer items-center gap-4 pr-4 pl-3 text-left text-body-large active:rounded-corner-md"
            :class="
              row.key === selected
                ? 'rounded-corner-lg bg-secondary-container font-semibold text-on-secondary-container'
                : 'rounded-corner-xl text-on-surface'
            "
            @click="emit('select', row.choice)"
          >
            <CategoryIcon :category="row.choice.icon" :src="row.choice.iconUrl" />
            <span class="min-w-0 flex-1 truncate">{{ row.choice.name }}</span>
            <IconCheck v-if="row.key === selected" class="size-5 flex-none" />
          </button>
          <span v-if="row.child" aria-hidden="true" class="w-10 flex-none"></span>
          <OraIconButton
            v-else
            :label="`${row.open ? 'Collapse' : 'Expand'} ${row.choice.name}`"
            :aria-expanded="row.open"
            @click="toggle(row.choice.categoryId)"
          >
            <IconChevronDown
              class="[transition:rotate_var(--motion-fast-spatial)]"
              :class="row.open && 'rotate-180'"
            />
          </OraIconButton>
        </template>
        <div
          v-else
          class="flex min-h-14 flex-1 items-center gap-3 pl-3 text-body-medium text-on-surface-variant"
        >
          <template v-if="row.status === 'error'">
            <span role="alert" class="min-w-0 flex-1">Couldn't load subcategories</span>
            <OraButton
              variant="text"
              :aria-label="`Retry ${row.category.name} subcategories`"
              @click="store.loadSubCategories(row.category.id)"
            >
              Retry
            </OraButton>
          </template>
          <span v-else-if="row.status === 'ready'">No subcategories</span>
          <OraLoadingIndicator v-else :size="32" label="Loading subcategories" />
        </div>
      </li>
    </ul>

    <template #footer>
      <footer class="px-6 pt-4 pb-6">
        <OraButton
          variant="outlined"
          size="m"
          class="w-full border-outline!"
          @click="emit('close')"
        >
          Cancel
        </OraButton>
      </footer>
    </template>
  </OraSheet>
</template>
