<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraMonthStrip from '@/core/designsystem/month-strip/OraMonthStrip.vue'
import OraSelectMenu from '@/core/designsystem/select-menu/OraSelectMenu.vue'
import type { DayActivity } from '@/features/transaction/presentation/stores/transactions'
import {
  addDays,
  dateParts,
  formatWeekday,
  monthWeeks,
  MONTH_NAMES,
  WEEKDAY_NAMES,
  withMonth,
  type IsoDate,
} from '@/core/common/date'

const props = defineProps<{
  /** The day selected when the picker opens. */
  initial: IsoDate
  today: IsoDate
  years: number[]
  /** Marks the days that already have transactions; null while that is not known. */
  activityOn: (date: IsoDate) => DayActivity | null
}>()

const emit = defineEmits<{
  confirm: [date: IsoDate]
  cancel: []
  /** A year came on screen, whose activity is wanted. */
  view: [year: number]
}>()

const titleId = useId()
const root = useTemplateRef('root')

/** Picked but not confirmed yet. */
const selected = ref(props.initial)
/** The month on screen, which may differ from the selected day's. */
const view = ref(dateParts(props.initial))

watch(
  () => view.value.year,
  (year) => emit('view', year),
  { immediate: true },
)

const gridLabel = computed(() => `${MONTH_NAMES[view.value.month]} ${view.value.year}`)

const weeks = computed(() =>
  monthWeeks(view.value.year, view.value.month).map((week) =>
    week.map((cell) => ({ ...cell, activity: props.activityOn(cell.date) })),
  ),
)

/** The day in the tab order: the selected one, or the 1st while another month shows. */
const tabDate = computed(() => {
  const days = weeks.value.flat().filter((cell) => cell.inMonth)
  return (days.find((cell) => cell.date === selected.value) ?? days[0])?.date
})

function activityText(activity: DayActivity | null, joiner: string) {
  return [
    activity?.income && 'income',
    activity?.expense && 'expense',
    activity?.transfer && 'transfer',
  ]
    .filter(Boolean)
    .join(joiner)
}

function dayLabel(date: IsoDate, activity: DayActivity | null) {
  const { year, month, day } = dateParts(date)
  const marks = activityText(activity, ' and ')
  return [
    `${day} ${MONTH_NAMES[month]} ${year}`,
    date === props.today && 'today',
    marks && `has ${marks}`,
  ]
    .filter(Boolean)
    .join(', ')
}

const summary = computed(() => {
  const activity = props.activityOn(selected.value)
  const marks = activityText(activity, ' & ')
  const day = `${formatWeekday(selected.value)} ${dateParts(selected.value).year}`
  if (!activity) return day
  return `${day} · ${marks ? `has ${marks}` : 'no transactions yet'}`
})

/** `month` may run past either end of the year. */
function show(year: number, month: number) {
  const first = new Date(year, month, 1)
  view.value = { year: first.getFullYear(), month: first.getMonth(), day: 1 }
}

async function focusIn(selector: string) {
  await nextTick()
  root.value?.querySelector<HTMLElement>(selector)?.focus()
}

/** Arrow keys walk the days; Page Up and Page Down walk the months. */
function onDayKeydown(event: KeyboardEvent, date: IsoDate) {
  const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
  const months = { PageUp: -1, PageDown: 1 }[event.key]
  if (!days && !months) return
  event.preventDefault()
  const { year, month } = dateParts(date)
  selected.value = days ? addDays(date, days) : withMonth(date, year, month + (months ?? 0))
  view.value = dateParts(selected.value)
  focusIn(`[data-date="${selected.value}"]`)
}

onMounted(() => root.value?.scrollIntoView?.({ block: 'nearest' }))
</script>

<!-- The docked date picker. It reports a date only on "Confirm". -->
<template>
  <div
    ref="root"
    role="group"
    :aria-labelledby="titleId"
    class="flex flex-col gap-3.5 rounded-corner-xl bg-surface-container-lowest px-4 pt-5 pb-4 inset-ring inset-ring-outline-variant"
  >
    <div class="flex items-center gap-2 px-1">
      <h3 :id="titleId" class="min-w-0 flex-1 text-title-large font-medium">Select date</h3>
      <OraSelectMenu
        label="Year"
        :options="years"
        :selected="view.year"
        @select="show($event, view.month)"
      />
    </div>

    <OraMonthStrip
      :month="view.month"
      @select="show(view.year, $event)"
      @step="show(view.year, view.month + $event)"
    />

    <div role="grid" :aria-label="gridLabel" class="flex flex-col gap-0.5">
      <div role="row" class="grid grid-cols-7">
        <span
          v-for="weekday in WEEKDAY_NAMES"
          :key="weekday"
          role="columnheader"
          class="flex h-8 items-center justify-center text-label-large font-semibold text-on-surface-variant"
        >
          {{ weekday }}
        </span>
      </div>
      <div v-for="week in weeks" :key="week[0]?.date" role="row" class="grid grid-cols-7">
        <template v-for="cell in week" :key="cell.date">
          <button
            v-if="cell.inMonth"
            type="button"
            role="gridcell"
            :data-date="cell.date"
            :aria-selected="cell.date === selected"
            :aria-current="cell.date === today ? 'date' : undefined"
            :aria-label="dayLabel(cell.date, cell.activity)"
            :tabindex="cell.date === tabDate ? 0 : -1"
            class="group focus-ring flex h-14.5 cursor-pointer flex-col items-center gap-0.75 rounded-corner-md pt-1"
            @click="selected = cell.date"
            @keydown="onDayKeydown($event, cell.date)"
          >
            <span
              class="transition-morph flex size-9.5 items-center justify-center text-body-medium font-medium tabular-nums"
              :class="[
                cell.date === selected
                  ? 'rounded-field bg-primary text-on-primary'
                  : 'rounded-[19px] text-on-surface group-hover:bg-surface-container-high',
                cell.date === today &&
                  cell.date !== selected &&
                  'inset-ring-[1.5px] inset-ring-primary',
              ]"
            >
              {{ cell.day }}
            </span>
            <span aria-hidden="true" class="flex h-1.5 gap-0.75">
              <span v-if="cell.activity?.income" class="size-1.5 rounded-full bg-success"></span>
              <span v-if="cell.activity?.expense" class="size-1.5 rounded-full bg-error"></span>
            </span>
          </button>
          <span
            v-else
            role="gridcell"
            aria-disabled="true"
            class="flex h-14.5 flex-col items-center pt-1"
          >
            <span
              class="flex size-9.5 items-center justify-center text-body-medium font-medium text-outline-variant tabular-nums"
            >
              {{ cell.day }}
            </span>
          </span>
        </template>
      </div>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-3 rounded-corner-lg bg-surface-container px-3.5 py-2.5"
    >
      <span class="text-body-medium font-medium" aria-live="polite">{{ summary }}</span>
      <span class="inline-flex items-center gap-3 text-label-medium text-on-surface-variant">
        <span class="inline-flex items-center gap-1.5">
          <span class="size-2 rounded-full bg-success"></span>Income
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="size-2 rounded-full bg-error"></span>Expense
        </span>
      </span>
    </div>

    <div class="flex gap-2.5">
      <OraButton variant="outlined" class="flex-1! border-primary!" @click="emit('cancel')">
        Cancel
      </OraButton>
      <OraButton class="flex-1!" @click="emit('confirm', selected)">Confirm</OraButton>
    </div>
  </div>
</template>
