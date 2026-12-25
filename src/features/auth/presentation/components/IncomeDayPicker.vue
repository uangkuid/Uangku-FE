<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'
import { dateParts, today, WEEKDAY_NAMES } from '@/core/common/date'

defineProps<{ disabled?: boolean }>()

/** The picked day of the month, 1 to 31; null while it is not known. */
const model = defineModel<number | null>({ required: true })

const DAYS = Array.from({ length: 31 }, (_, index) => index + 1)
/** The next month's first days, which only fill the last week as the design does. */
const TRAILING = [1, 2, 3, 4]

const todayDay = dateParts(today()).day
const group = useTemplateRef('group')
const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 7, ArrowLeft: -1, ArrowUp: -7 }

async function onKeydown(event: KeyboardEvent) {
  const step = steps[event.key]
  if (!step) return
  event.preventDefault()
  model.value = Math.min(Math.max((model.value ?? 1) + step, 1), DAYS.length)
  await nextTick()
  group.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
}
</script>

<!--
  A day of the month, 1 to 31, laid out as a calendar month without a month: the income day of Date
  Settings. Today's day is outlined.
-->
<template>
  <div class="flex flex-col gap-1 text-center">
    <div aria-hidden="true" class="grid grid-cols-7 text-label-large font-semibold">
      <span v-for="name in WEEKDAY_NAMES" :key="name">{{ name }}</span>
    </div>
    <div
      ref="group"
      role="radiogroup"
      aria-label="Income day"
      class="grid grid-cols-7 gap-y-1"
      @keydown="onKeydown"
    >
      <button
        v-for="day in DAYS"
        :key="day"
        type="button"
        role="radio"
        :aria-checked="model === day"
        :tabindex="day === (model ?? 1) ? 0 : -1"
        :disabled="disabled"
        class="focus-ring group flex h-11 items-center justify-center rounded-full"
        @click="model = day"
      >
        <span
          class="flex size-9 items-center justify-center rounded-full text-body-medium"
          :class="[
            model === day
              ? 'bg-primary text-on-primary'
              : 'group-hover:bg-on-surface/8 group-disabled:text-on-surface/38',
            day === todayDay && model !== day && 'inset-ring-[1.5px] inset-ring-primary',
          ]"
        >
          {{ day }}
        </span>
      </button>
      <span
        v-for="day in TRAILING"
        :key="`next-${day}`"
        aria-hidden="true"
        class="flex h-11 items-center justify-center text-body-medium text-on-surface/38"
      >
        {{ day }}
      </span>
    </div>
  </div>
</template>
