<script setup lang="ts">
import { useId } from 'vue'
import IconChevronRight from '@/core/designsystem/icons/IconChevronRight.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import CategoryIcon from '@/core/designsystem/category-icon/CategoryIcon.vue'
import OraLoadingIndicator from '@/core/designsystem/loading-indicator/OraLoadingIndicator.vue'
import { onRadioKeydown, radioTabindex } from '@/core/designsystem/shared/radioGroup'
import type { LoadStatus } from '@/features/category/presentation/stores/categories'
import type { CategoryChoice } from './categories'

const props = defineProps<{
  choices: CategoryChoice[]
  /** Whether the categories have arrived. */
  status: LoadStatus
  /** Whether the full list, opened by "More", is showing. */
  moreOpen: boolean
  error?: string
}>()

/** Key of the picked category. */
const picked = defineModel<string>()

defineEmits<{ more: []; retry: [] }>()

const labelId = useId()
const errorId = useId()

function tabindex(index: number) {
  return radioTabindex(
    props.choices.map((choice) => choice.key),
    picked.value,
    index,
  )
}
</script>

<template>
  <div class="flex flex-col gap-2.5">
    <div class="flex items-center justify-between">
      <span :id="labelId" class="text-title-small font-semibold">Category</span>
      <OraButton
        variant="text"
        class="-my-2 -mr-2 gap-0.5! pr-2! pl-3.5!"
        aria-haspopup="dialog"
        :aria-expanded="moreOpen"
        :disabled="status !== 'ready'"
        @click="$emit('more')"
      >
        More
        <IconChevronRight />
      </OraButton>
    </div>
    <div
      v-if="status === 'ready'"
      role="radiogroup"
      :aria-labelledby="labelId"
      :aria-describedby="error ? errorId : undefined"
      class="grid grid-cols-4 gap-1 rounded-corner-xl p-1 sm:gap-2 [transition:box-shadow_var(--motion-fast-effects)]"
      :class="error && 'inset-ring-3 inset-ring-error'"
      @keydown="onRadioKeydown"
    >
      <button
        v-for="(choice, index) in choices"
        :key="choice.key"
        type="button"
        role="radio"
        :aria-checked="choice.key === picked"
        :tabindex="tabindex(index)"
        class="state-layer focus-ring transition-morph flex min-w-0 cursor-pointer flex-col items-center gap-2 px-0.5 pt-3.5 pb-3 text-center text-label-small font-semibold tracking-normal active:rounded-corner-md sm:px-1.5 sm:text-[12px]"
        :class="
          choice.key === picked
            ? 'rounded-corner-xl bg-secondary-container text-on-secondary-container'
            : 'rounded-[18px] bg-surface-container-lowest text-on-surface'
        "
        @click="picked = choice.key"
      >
        <CategoryIcon :category="choice.icon" :src="choice.iconUrl" />
        <!-- Long names ("Telecommunication") take a hyphen on narrow phones. -->
        <span class="max-w-full wrap-break-word hyphens-auto">{{ choice.name }}</span>
      </button>
    </div>
    <div
      v-else
      class="flex min-h-24 flex-col items-center justify-center gap-2 rounded-corner-xl bg-surface-container-lowest p-4"
    >
      <template v-if="status === 'error'">
        <span role="alert" class="text-body-medium text-on-surface-variant">
          Couldn't load categories
        </span>
        <OraButton variant="tonal" @click="$emit('retry')">Retry</OraButton>
      </template>
      <OraLoadingIndicator v-else label="Loading categories" />
    </div>
    <span
      v-if="error"
      :id="errorId"
      role="alert"
      class="px-3 text-[13px] leading-4.5 font-semibold text-error"
    >
      {{ error }}
    </span>
  </div>
</template>
