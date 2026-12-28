<script setup lang="ts">
import { computed, ref, useAttrs, useSlots } from 'vue'

import IconCheckCircleFilled from '../icons/IconCheckCircleFilled.vue'
import IconCloseCircle from '../icons/IconCloseCircle.vue'
import IconInfoFilled from '../icons/IconInfoFilled.vue'
import IconWarningFilled from '../icons/IconWarningFilled.vue'

// Attributes such as `type`, `placeholder` and `autocomplete` belong on the <input>.
defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    id: string
    label: string
    /**
     * `stacked` is the Orata field with its label above. `outlined` and `filled` are the M3 fields
     * whose label rests in the field and floats up on focus or input.
     */
    variant?: 'stacked' | 'outlined' | 'filled'
    /** Hint below the field. An error message replaces it. */
    supportingText?: string
    /** Error message; a non-empty value marks the field as invalid. */
    error?: string
    required?: boolean
    readonly?: boolean
    disabled?: boolean
    /** Stacked field height: large 56px, medium 48px, small 40px. */
    size?: 'large' | 'medium' | 'small'
    /** Stacked field: the value wraps and the field grows with it; `size` is then its minimum. */
    multiline?: boolean
    /** Stacked field: line with an icon above the hint. An error message takes its place. */
    information?: string
    /** Stacked field: the value was accepted (green outline and information line). */
    success?: boolean
    /** Stacked field: the value cannot be edited until the user unlocks it. */
    locked?: boolean
    unlockLabel?: string
    /** Stacked field: a clear button while there is a value. */
    clearable?: boolean
    clearLabel?: string
    /** Stacked field: text inside the field before the input, and after it. */
    prefixText?: string
    suffixText?: string
  }>(),
  {
    variant: 'stacked',
    supportingText: undefined,
    error: undefined,
    size: 'large',
    information: undefined,
    unlockLabel: 'Unlock',
    clearLabel: 'Clear',
    prefixText: undefined,
    suffixText: undefined,
  },
)

const emit = defineEmits<{ unlock: [] }>()

const model = defineModel<string>({ required: true })
const attrs = useAttrs()
const slots = useSlots()
const errorId = computed(() => `${props.id}-error`)
const informationId = computed(() => `${props.id}-information`)
const supportingId = computed(() => `${props.id}-supporting`)
// The stacked field keeps its hint beside an error; the floating fields swap one for the other.
const stacked = computed(() => props.variant === 'stacked')
const informationText = computed(() => props.error || (stacked.value ? props.information : ''))
const showHint = computed(() =>
  stacked.value ? Boolean(props.supportingText) : !props.error && Boolean(props.supportingText),
)
const describedBy = computed(() => {
  const ids = []
  if (props.error) ids.push(errorId.value)
  else if (informationText.value) ids.push(informationId.value)
  if (showHint.value) ids.push(supportingId.value)
  return ids.length ? ids.join(' ') : undefined
})
const maxLength = computed(() => {
  const value = Number(attrs.maxlength)
  return stacked.value && value > 0 ? value : 0
})
const showClear = computed(
  () =>
    stacked.value &&
    props.clearable &&
    model.value !== '' &&
    !props.disabled &&
    !props.readonly &&
    !props.locked,
)
const inactive = computed(() => props.readonly || props.locked)
const wraps = computed(() => stacked.value && props.multiline)
const heightClass = computed(() => {
  const height = props.size === 'small' ? 'h-10' : props.size === 'medium' ? 'h-12' : 'h-14'
  return wraps.value ? `min-${height} py-3` : height
})
const informationColor = computed(() => {
  if (props.disabled) return 'text-on-surface/38'
  if (props.error) return 'text-error'
  return props.success ? 'text-success' : 'text-on-surface-variant'
})

const input = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
// The clear button disappears with the value; keep focus in the field so typing continues.
function clear() {
  model.value = ''
  input.value?.focus()
}

const focused = ref(false)
// These inputs always show their format, which a resting label would cover.
const formatted = ['date', 'time', 'datetime-local', 'month', 'week']
const floated = computed(
  () => focused.value || model.value !== '' || formatted.includes(String(attrs.type)),
)

/* Stacked outline per state: 1px at rest and on hover, 3px (border plus inset ring) with focus. */
const stateClasses = computed(() => {
  if (props.disabled) return 'border-on-surface/12 text-on-surface/38'
  if (props.error) {
    return 'border-error not-has-[.field-control:focus]:hover:border-on-error-container has-[.field-control:focus]:inset-ring-2 has-[.field-control:focus]:inset-ring-error'
  }
  if (props.success) {
    return 'border-success not-has-[.field-control:focus]:hover:border-on-success-container has-[.field-control:focus]:inset-ring-2 has-[.field-control:focus]:inset-ring-success'
  }
  const focus =
    'has-[.field-control:focus]:border-primary has-[.field-control:focus]:inset-ring-2 has-[.field-control:focus]:inset-ring-primary'
  if (props.locked) return 'border-outline-variant bg-surface-container-highest'
  return props.readonly
    ? `border-outline-variant bg-surface-container-highest ${focus}`
    : `border-outline not-has-[.field-control:focus]:hover:border-on-surface ${focus}`
})

/** The outline of the floating `outlined` field, drawn on a fieldset so the label notches it. */
const outlineClasses = computed(() => {
  if (props.disabled) return 'border border-on-surface/12'
  if (props.error) {
    return focused.value ? 'border-3 border-error' : 'border border-error'
  }
  if (focused.value) return 'border-3 border-primary'
  return props.readonly
    ? 'border border-outline-variant'
    : 'border border-outline group-hover:border-on-surface'
})

/** The container and active indicator of the floating `filled` field. */
const filledClasses = computed(() => {
  const container = 'rounded-t-field border-b bg-surface-container-highest'
  if (props.disabled) return `${container} border-on-surface/38 bg-on-surface/4!`
  if (props.error) {
    return `${container} border-error ${focused.value ? 'shadow-[inset_0_-2px_0_var(--error)]' : ''}`
  }
  return focused.value
    ? `${container} border-primary shadow-[inset_0_-2px_0_var(--primary)]`
    : `${container} border-on-surface-variant`
})

const labelClasses = computed(() => {
  let position: string
  if (!floated.value) {
    position = `top-4 text-body-large ${slots.icon ? 'left-13' : 'left-4'}`
  } else if (props.variant === 'outlined') {
    position = '-top-2 left-5.5 text-body-small'
  } else {
    position = `top-2 text-body-small ${slots.icon ? 'left-13' : 'left-4'}`
  }
  let color = 'text-on-surface-variant'
  if (props.disabled) color = 'text-on-surface/38'
  else if (props.error) color = 'text-error'
  else if (focused.value) color = 'text-primary'
  return [position, color]
})
</script>

<template>
  <div class="flex flex-col" :class="variant === 'stacked' ? 'gap-2' : 'gap-1'">
    <label
      v-if="variant === 'stacked'"
      :for="id"
      class="text-label-large"
      :class="{ 'text-on-surface/38': disabled }"
    >
      {{ label }}
      <span v-if="required" aria-hidden="true" class="text-body-small font-medium text-error"
        >*</span
      >
    </label>
    <div
      class="relative flex items-center gap-3 text-on-surface"
      :class="[
        variant === 'stacked' ? heightClass : 'h-14',
        $slots.trailing ? 'pr-2' : 'pr-4',
        variant === 'stacked'
          ? [
              'rounded-field border pl-4 [transition:border-color_var(--motion-fast-effects),box-shadow_var(--motion-fast-effects)]',
              stateClasses,
            ]
          : [
              'group',
              $slots.icon ? 'pl-3' : 'pl-3.5',
              variant === 'filled' && [
                filledClasses,
                '[transition:border-color_var(--motion-fast-effects),box-shadow_var(--motion-fast-effects)]',
              ],
              disabled && 'text-on-surface/38',
            ],
      ]"
    >
      <fieldset
        v-if="variant === 'outlined'"
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 -top-2 bottom-0 m-0 min-w-0 rounded-field px-4 [transition:border-color_var(--motion-fast-effects)]"
        :class="outlineClasses"
      >
        <legend
          class="invisible h-4 overflow-hidden p-0 text-body-small whitespace-nowrap"
          :class="floated ? 'max-w-full px-1!' : 'max-w-0'"
        >
          {{ label }}{{ required ? ' *' : '' }}
        </legend>
      </fieldset>
      <span
        v-if="stacked && prefixText"
        class="flex flex-none items-center gap-3 text-on-surface-variant"
        :class="[
          size === 'small' ? 'text-body-medium' : 'text-body-large',
          disabled && 'opacity-38',
        ]"
      >
        {{ prefixText }}
        <span aria-hidden="true" class="h-5 w-px bg-outline-variant"></span>
      </span>
      <span
        v-if="variant === 'stacked' || $slots.icon"
        class="flex flex-none [&>svg]:size-6"
        :class="error ? 'text-error' : !disabled && 'text-on-surface-variant'"
      >
        <slot name="icon" />
      </span>
      <!-- A text area does not size itself to its value: an unseen copy of it sets the height. -->
      <span v-if="wraps" class="grid min-w-0 flex-1 grid-cols-1">
        <span
          aria-hidden="true"
          class="invisible col-start-1 row-start-1 px-0.5 wrap-break-word whitespace-pre-wrap"
          :class="[size === 'small' ? 'text-body-medium' : 'text-body-large', attrs.class]"
          v-text="model"
        ></span>
        <textarea
          v-bind="attrs"
          :id="id"
          ref="input"
          v-model="model"
          rows="1"
          class="field-control col-start-1 row-start-1 w-full resize-none overflow-hidden bg-transparent px-0.5 wrap-break-word caret-primary outline-none placeholder:text-on-surface-variant disabled:placeholder:text-on-surface/38"
          :class="size === 'small' ? 'text-body-medium' : 'text-body-large'"
          :required="required"
          :readonly="inactive"
          :disabled="disabled"
          :aria-invalid="error ? true : undefined"
          :aria-describedby="describedBy"
          @focus="focused = true"
          @blur="focused = false"
        ></textarea>
      </span>
      <input
        v-else
        v-bind="attrs"
        :id="id"
        ref="input"
        v-model="model"
        class="field-control w-full min-w-0 flex-1 bg-transparent px-0.5 py-px caret-primary outline-none disabled:placeholder:text-on-surface/38"
        :class="[
          stacked && size === 'small' ? 'text-body-medium' : 'text-body-large',
          variant === 'filled' && 'self-end pb-2',
          variant !== 'stacked' && !floated
            ? 'placeholder:text-transparent'
            : 'placeholder:text-on-surface-variant',
        ]"
        :required="required"
        :readonly="inactive"
        :disabled="disabled"
        :aria-invalid="error ? true : undefined"
        :aria-describedby="describedBy"
        @focus="focused = true"
        @blur="focused = false"
      />
      <!-- After the input in the DOM; positioned over the field. -->
      <label
        v-if="variant !== 'stacked'"
        :for="id"
        class="pointer-events-none absolute max-w-[calc(100%-32px)] truncate [transition:top_var(--motion-fast-spatial),left_var(--motion-fast-spatial),font-size_var(--motion-fast-spatial),color_var(--motion-fast-effects)]"
        :class="labelClasses"
      >
        {{ label }}<span v-if="required" aria-hidden="true"> *</span>
      </label>
      <button
        v-if="showClear"
        type="button"
        :aria-label="clearLabel"
        class="touch-target flex flex-none rounded-full text-on-surface-variant focus-ring [&>svg]:size-5"
        @click="clear"
      >
        <IconCloseCircle />
      </button>
      <span
        v-if="stacked && suffixText"
        class="flex flex-none items-center gap-3 text-on-surface-variant"
        :class="[
          size === 'small' ? 'text-body-medium' : 'text-body-large',
          disabled && 'opacity-38',
        ]"
      >
        <span aria-hidden="true" class="h-5 w-px bg-outline-variant"></span>
        {{ suffixText }}
      </span>
      <button
        v-if="stacked && locked"
        type="button"
        :disabled="disabled"
        class="flex-none rounded-full px-2 text-label-large text-primary focus-ring disabled:text-on-surface/38"
        @click="emit('unlock')"
      >
        {{ unlockLabel }}
      </button>
      <slot name="trailing" />
    </div>
    <span
      v-if="informationText"
      :id="error ? errorId : informationId"
      :role="error ? 'alert' : undefined"
      class="flex items-center gap-1 text-body-small"
      :class="[informationColor, error && 'font-medium', !stacked && 'px-4']"
    >
      <template v-if="stacked">
        <IconWarningFilled v-if="error" class="size-4 flex-none" />
        <IconCheckCircleFilled v-else-if="success" class="size-4 flex-none" />
        <IconInfoFilled v-else class="size-4 flex-none" />
      </template>
      {{ informationText }}
    </span>
    <div
      v-if="showHint || maxLength"
      class="flex justify-between gap-3 text-body-small text-on-surface-variant"
      :class="!stacked && 'px-4'"
    >
      <span v-if="showHint" :id="supportingId">{{ supportingText }}</span>
      <span v-if="maxLength" class="ml-auto tabular-nums">{{ model.length }}/{{ maxLength }}</span>
    </div>
  </div>
</template>
