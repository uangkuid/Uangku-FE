<script setup lang="ts">
import { ref, useId } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraModalSheet from '@/core/designsystem/sheet/OraModalSheet.vue'
import OraTextField from '@/core/designsystem/text-field/OraTextField.vue'
import type { Category, SubCategory } from '@/core/model'
import { isNameTaken } from '@/features/category/domain/usecase/categories'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import {
  duplicateNameCopy,
  subCategoryErrorCopy,
} from '@/features/category/presentation/subCategoryErrorCopy'

/** The longest name the backend takes. */
const MAX_LENGTH = 255

const props = defineProps<{
  category: Category
  /** The one to rename; without it, a new one is made. */
  subCategory?: SubCategory
}>()

const emit = defineEmits<{ close: [] }>()

const store = useCategoriesStore()
const formId = useId()
const fieldId = useId()

const name = ref(props.subCategory?.name ?? '')
const nameError = ref('')
const failure = ref('')
/** A save that failed may have been made all the same, so then even the old name is sent. */
let unsure = false

// What is typed while it is being saved would be lost, so the sheet stays.
function close() {
  if (!store.savingSubCategory) emit('close')
}

async function save() {
  if (store.savingSubCategory) return
  const wanted = name.value.trim()
  failure.value = ''
  if (!wanted) nameError.value = 'Enter a sub category name.'
  else if (wanted.length > MAX_LENGTH) nameError.value = `Use ${MAX_LENGTH} characters or fewer.`
  else if (wanted === props.subCategory?.name && !unsure) return emit('close')
  else if (isNameTaken(store.subCategoriesOf(props.category.id).items, wanted, props.subCategory)) {
    nameError.value = duplicateNameCopy(wanted)
  }
  if (nameError.value) return

  try {
    if (props.subCategory) await store.renameSubCategory(props.subCategory, wanted)
    else await store.createSubCategory(props.category.id, wanted)
    emit('close')
  } catch (error) {
    unsure = true
    failure.value = subCategoryErrorCopy(error, wanted)
  }
}
</script>

<!-- `Popup — New sub category` and `Popup — Edit sub category`, stacked over the subcategories. -->
<template>
  <OraModalSheet
    :title="subCategory ? 'Edit Sub Category' : 'New Sub Category'"
    :overline="`Category · ${category.name}`"
    @close="close"
  >
    <span
      aria-hidden="true"
      class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
    ></span>

    <form :id="formId" class="flex flex-col gap-4 px-7 pt-2 pb-6" novalidate @submit.prevent="save">
      <p class="text-body-large text-on-surface-variant">
        Organize your spending even better by grouping transactions into sub categories. This helps
        you understand where your money really goes.
      </p>
      <OraTextField
        :id="fieldId"
        v-model="name"
        label="Name"
        placeholder="Enter sub category name"
        autocomplete="off"
        required
        data-autofocus
        :readonly="store.savingSubCategory"
        :error="nameError"
        @update:model-value="nameError = ''"
      />
      <p v-if="failure" role="alert" class="text-body-medium text-error">{{ failure }}</p>
    </form>

    <template #footer>
      <footer class="flex gap-3 px-6 pt-4 pb-6 *:flex-1">
        <OraButton
          variant="outlined"
          size="m"
          class="border-outline!"
          :disabled="store.savingSubCategory"
          @click="close"
        >
          Cancel
        </OraButton>
        <OraButton
          type="submit"
          size="m"
          :form="formId"
          :disabled="store.savingSubCategory"
          :aria-busy="store.savingSubCategory"
        >
          {{ store.savingSubCategory ? 'Saving…' : 'Save' }}
        </OraButton>
      </footer>
    </template>
  </OraModalSheet>
</template>
