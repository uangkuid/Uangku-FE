<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import IconChevronDown from '@/core/designsystem/icons/IconChevronDown.vue'
import CalendarMonth from '@/features/transaction/presentation/components/CalendarMonth.vue'
import type { TransactionEntry } from '@/features/transaction/presentation/transactionEntry'
import { useSwipePager } from '@/features/transaction/presentation/composables/useSwipePager'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraMonthStrip from '@/core/designsystem/month-strip/OraMonthStrip.vue'
import OraSelectMenu from '@/core/designsystem/select-menu/OraSelectMenu.vue'
import { readSpring } from '@/core/designsystem/shared/useListMotion'
import { FULL_MONTH_NAMES, WEEKDAY_NAMES, type IsoDate } from '@/core/common/date'

defineProps<{
  /** The years to choose from. */
  years: number[]
  today: IsoDate
  /** The transactions to mark on the days, of any month. */
  entries: Pick<TransactionEntry, 'date' | 'amount' | 'transfer'>[]
}>()

const year = defineModel<number>('year', { required: true })
/** 0 for January. */
const month = defineModel<number>('month', { required: true })
/** The only day listed; none while the whole month is. */
const day = defineModel<IsoDate | undefined>('day')

const expanded = ref(false)

const gridLabel = computed(() => `${FULL_MONTH_NAMES[month.value]} ${year.value}`)

function hasMonth(index: number) {
  return index >= 0 && index <= 11
}

function showMonth(next: number) {
  if (!hasMonth(next)) return
  month.value = next
  day.value = undefined
}

const pager = useTemplateRef('pager')

/** How far a swipe had dragged the page as it turned it; 0 for other changes of month. */
let swiped = 0

const swipe = useSwipePager(() => pager.value, {
  canTurn: (step) => hasMonth(month.value + step),
  turn: (step, offset) => {
    swiped = offset
    showMonth(month.value + step)
  },
})
const peeking = swipe.peeking

/** The months on either side of the shown one, which a swipe brings into sight. */
const neighbours = computed(() =>
  [-1, 1]
    .map((step) => ({ step, month: month.value + step }))
    .filter((neighbour) => hasMonth(neighbour.month)),
)

/** Whether the next page comes in from the right, as for a later month, or from the left. */
const forward = ref(true)
// Runs before the DOM is patched, so the pages that are about to move know which way to go.
watch(
  () => year.value * 12 + month.value,
  (next, previous) => {
    forward.value = next > previous
    // Set on the element itself, as the pages read it before Vue would have patched a style.
    pager.value?.style.setProperty('--swiped', `${swiped}px`)
    swiped = 0
  },
)

/** The height of the pager as the last page started to leave. */
let leavingHeight = 0

function leavePage(page: Element) {
  const parent = page.parentElement!
  leavingHeight = parent.offsetHeight
  // After quick turns, only the page that was just current stays in sight.
  for (const older of parent.querySelectorAll(':scope > [data-leaving]')) {
    older.classList.add('invisible')
  }
  page.setAttribute('data-leaving', '')
  page.setAttribute('inert', '')
  page.setAttribute('aria-hidden', 'true')
}

/** Months differ in their number of weeks, so the pager's height follows the page coming in. */
function enterPage(page: Element) {
  const parent = page.parentElement
  if (!parent || typeof parent.animate !== 'function') return
  const to = (page as HTMLElement).offsetHeight
  parent.animate(
    [{ height: `${leavingHeight}px` }, { height: `${to}px` }],
    readSpring(parent, '--motion-default-spatial'),
  )
}
</script>

<!--
  The month's days, as one week or in full. Pressing a day lists only that day, and swiping the days
  sideways changes the month.
-->
<template>
  <section
    aria-label="Calendar"
    class="flex min-w-0 flex-col gap-3.5 rounded-card bg-surface-container-low px-3 pt-5 pb-2 sm:px-5"
  >
    <div class="flex items-center justify-between gap-3 pl-2">
      <h2 class="text-title-medium font-semibold">{{ FULL_MONTH_NAMES[month] }}</h2>
      <OraSelectMenu label="Year" :options="years" :selected="year" @select="year = $event" />
    </div>

    <OraMonthStrip
      class="-mx-2"
      :month="month"
      :disable-previous="month === 0"
      :disable-next="month === 11"
      @select="showMonth"
      @step="showMonth(month + $event)"
    />

    <div role="grid" :aria-label="gridLabel" class="flex flex-col">
      <div role="row" class="grid grid-cols-7">
        <span
          v-for="weekday in WEEKDAY_NAMES"
          :key="weekday"
          role="columnheader"
          class="flex h-7 items-center justify-center text-label-large font-semibold"
        >
          {{ weekday }}
        </span>
      </div>
      <!--
        Each month is a page, and the pages slide past one another. They reach the card's edges, and
        the room around them keeps the focus rings whole.
      -->
      <div
        class="-mx-3 -my-1.5 touch-pan-y touch-pinch-zoom overflow-clip px-3 py-1.5 select-none sm:-mx-5 sm:px-5"
        @pointerdown="swipe.pointerdown"
        @pointermove="swipe.pointermove"
        @pointerup="swipe.pointerup"
        @pointercancel="swipe.pointercancel"
        @click.capture="swipe.click"
      >
        <div ref="pager" class="relative">
          <Transition
            enter-active-class="[transition:translate_var(--motion-default-spatial)]"
            :enter-from-class="
              forward
                ? 'translate-x-[calc(100%+var(--swiped,0px))]'
                : 'translate-x-[calc(-100%+var(--swiped,0px))]'
            "
            leave-active-class="absolute inset-x-0 top-0 [transition:translate_var(--motion-default-spatial)]"
            leave-from-class="translate-x-[var(--swiped,0px)]"
            :leave-to-class="forward ? '-translate-x-full' : 'translate-x-full'"
            @before-leave="leavePage"
            @enter="enterPage"
          >
            <CalendarMonth
              :key="gridLabel"
              :year="year"
              :month="month"
              :today="today"
              :entries="entries"
              :day="day"
              :expanded="expanded"
              @press="day = $event === day ? undefined : $event"
            />
          </Transition>
          <template v-if="peeking">
            <CalendarMonth
              v-for="neighbour in neighbours"
              :key="`neighbour-${neighbour.month}`"
              inert
              aria-hidden="true"
              class="absolute inset-x-0 top-0"
              :class="neighbour.step < 0 ? '-translate-x-full' : 'translate-x-full'"
              :year="year"
              :month="neighbour.month"
              :today="today"
              :entries="entries"
              :expanded="expanded"
            />
          </template>
        </div>
      </div>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-x-3 border-t border-outline-variant pt-1"
    >
      <span class="inline-flex items-center gap-3 pl-2 text-label-medium text-on-surface-variant">
        <span class="inline-flex items-center gap-1.5">
          <span class="size-2 rounded-full bg-success"></span>Income
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="size-2 rounded-full bg-error"></span>Expense
        </span>
      </span>
      <OraButton variant="text" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? 'Show week' : 'Show month' }}
        <IconChevronDown
          class="[transition:rotate_var(--motion-fast-spatial)]"
          :class="expanded && 'rotate-180'"
        />
      </OraButton>
    </div>
  </section>
</template>
