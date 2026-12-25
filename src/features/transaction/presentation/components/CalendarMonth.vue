<script setup lang="ts">
import { computed } from 'vue'
import { dateParts, FULL_MONTH_NAMES, monthWeeks, type IsoDate } from '@/core/common/date'
import {
  counted,
  type TransactionEntry,
} from '@/features/transaction/presentation/transactionEntry'

const props = defineProps<{
  year: number
  /** 0 for January. */
  month: number
  today: IsoDate
  /** The transactions to mark on the days. */
  entries: Pick<TransactionEntry, 'date' | 'amount' | 'transfer'>[]
  /** The selected day, if one is. */
  day?: IsoDate
  /** Shows every week rather than one. */
  expanded: boolean
}>()

const emit = defineEmits<{ press: [date: IsoDate] }>()

const weeks = computed(() =>
  monthWeeks(props.year, props.month).map((week) =>
    week.map((cell) => {
      const own = props.entries.filter((entry) => entry.date === cell.date)
      const marked = counted(own)
      return {
        ...cell,
        count: own.length,
        income: marked.some((entry) => entry.amount > 0),
        spending: marked.some((entry) => entry.amount < 0),
      }
    }),
  ),
)

/** Collapsed, the calendar shows the week of the selected day, or else of today. */
const focusWeek = computed(() => {
  const now = dateParts(props.today)
  const isCurrent = now.year === props.year && now.month === props.month
  const focus = props.day ?? (isCurrent ? props.today : undefined)
  const week = weeks.value.find((cells) =>
    cells.some((cell) => cell.inMonth && cell.date === focus),
  )
  return week ?? weeks.value[0]!
})

function dayLabel(cell: { date: IsoDate; day: number; count: number }) {
  return [
    `${cell.day} ${FULL_MONTH_NAMES[props.month]}`,
    cell.date === props.today && 'today',
    cell.count && `${cell.count} ${cell.count === 1 ? 'transaction' : 'transactions'}`,
  ]
    .filter(Boolean)
    .join(', ')
}
</script>

<!-- One month's rows of a calendar grid. -->
<template>
  <div>
    <!-- A week that isn't shown folds to no height, so the month opens out from the shown week. -->
    <div
      v-for="week in weeks"
      :key="week[0]?.date"
      class="grid [transition:grid-template-rows_var(--motion-default-spatial),opacity_var(--motion-default-effects),visibility_var(--motion-default-effects)]"
      :class="
        expanded || week === focusWeek ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr] opacity-0'
      "
    >
      <!-- Clips the folding week, but never the focus ring of one of its days. -->
      <div class="overflow-hidden has-focus-visible:overflow-visible">
        <div role="row" class="grid grid-cols-7 pt-0.5">
          <template v-for="cell in week" :key="cell.date">
            <button
              v-if="cell.inMonth"
              type="button"
              role="gridcell"
              :aria-selected="cell.date === day"
              :aria-current="cell.date === today ? 'date' : undefined"
              :aria-label="dayLabel(cell)"
              class="group focus-ring flex h-13.5 cursor-pointer flex-col items-center gap-0.75 rounded-corner-md pt-1"
              @click="emit('press', cell.date)"
            >
              <span
                class="transition-morph flex size-9 items-center justify-center text-body-medium font-semibold tabular-nums"
                :class="[
                  cell.date === day
                    ? 'rounded-corner-md bg-primary text-on-primary'
                    : 'rounded-[18px] text-on-surface group-hover:bg-surface-container-high',
                  cell.date === today &&
                    cell.date !== day &&
                    'inset-ring-[1.5px] inset-ring-primary',
                ]"
              >
                {{ cell.day }}
              </span>
              <span aria-hidden="true" class="flex h-1.5 gap-0.75">
                <span v-if="cell.income" class="size-1.5 rounded-full bg-success"></span>
                <span v-if="cell.spending" class="size-1.5 rounded-full bg-error"></span>
              </span>
            </button>
            <span
              v-else
              role="gridcell"
              aria-disabled="true"
              class="flex h-13.5 flex-col items-center pt-1"
            >
              <span
                class="flex size-9 items-center justify-center text-body-medium font-semibold text-outline-variant tabular-nums"
              >
                {{ cell.day }}
              </span>
            </span>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
