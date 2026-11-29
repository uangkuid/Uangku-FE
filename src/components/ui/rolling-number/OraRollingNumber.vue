<script setup lang="ts">
import { computed, onMounted, onUnmounted, useTemplateRef } from 'vue'

const props = defineProps<{
  /** The formatted number on screen before the roll, e.g. `680.000`. */
  from: string
  /** The formatted number the reels stop on. */
  to: string
  /**
   * The two texts differ in shape, like a number and its mask: they are aligned at the start, and
   * each reel's width follows its character from the old one to the new.
   */
  morph?: boolean
}>()

/** The last reel has stopped. */
const emit = defineEmits<{ done: [] }>()

/** The first reel spins this long; each one to its right stops a beat later. */
const FIRST_STOP_MS = 500
const STAGGER_MS = 90

/** The character that stands in for a hidden digit. */
const MASK = '•'

const isDigit = (char: string) => char >= '0' && char <= '9'
const turns = (char: string) => isDigit(char) || char === MASK

interface Reel {
  direction: 'up' | 'down'
  /** Top to bottom. */
  digits: string[]
  /** Where the strip starts and stops, as a share of its height. */
  start: string
  end: string
}

/** A character that holds still, or a reel that turns to it. */
type Column = { char: string; previous: string; duration?: number } & Partial<Reel>

/**
 * The strip of a reel that turns from one character to another, a full turn of the digits included.
 * It turns upward when the digit grows or appears, downward when it shrinks, or goes behind a mask.
 */
function reel(from: string, to: string): Reel {
  const start = isDigit(from) ? Number(from) : 0
  const stop = isDigit(to) ? Number(to) : 0
  const hiding = to === MASK || (to === ' ' && from !== MASK)
  const up = !hiding && !(isDigit(from) && isDigit(to) && stop <= start)
  const direction = up ? 1 : -1
  const distance = 10 + (((stop - start) * direction + 10) % 10)
  // From the start to one digit past the target, which shows when the reel overshoots.
  const digits = Array.from({ length: distance + 2 }, (_, step) =>
    String((start + direction * step + 20) % 10),
  )
  if (!isDigit(from)) digits[0] = from
  if (!isDigit(to)) digits[distance] = to
  // A reel that turns downward reads the same strip from the bottom.
  if (!up) digits.reverse()

  const offset = (index: number) => `${(-100 * index) / digits.length}%`
  return {
    direction: up ? 'up' : 'down',
    digits,
    start: offset(up ? 0 : digits.length - 1),
    end: offset(up ? distance : 1),
  }
}

/** One column per character. Only the digits and masks that change turn; the others hold still. */
const columns = computed<Column[]>(() => {
  // Numbers align on the right, where the thousands separators line up.
  const length = props.morph ? Math.max(props.from.length, props.to.length) : props.to.length
  const before = props.morph ? props.from.padEnd(length) : props.from.padStart(length)
  const after = props.to.padEnd(length, ' ')
  let reels = 0

  return Array.from({ length }, (_, index) => {
    const previous = before[index] ?? ' '
    // A blank past the end of `to` takes no room, unlike a space within it.
    const char = props.to[index] ?? ''
    const target = after[index] ?? ' '
    if (target === previous || !(turns(target) || turns(previous))) return { char, previous }
    const duration = FIRST_STOP_MS + STAGGER_MS * reels++
    return { char, previous, ...reel(previous, target), duration }
  })
})

const root = useTemplateRef('root')
let timer: ReturnType<typeof setTimeout>

/** Takes each reel from the width of its old character to that of its new one. */
function morphWidths() {
  root.value?.querySelectorAll<HTMLElement>('[data-testid="reel"]').forEach((column) => {
    const old = column.querySelector('[data-previous]')
    if (!old) return
    const from = old.getBoundingClientRect().width
    const to = column.getBoundingClientRect().width
    column.animate?.([{ width: `${from}px` }, { width: `${to}px` }], {
      duration: Number(column.dataset.duration),
      easing: 'cubic-bezier(0.3, 0, 0.15, 1)',
      fill: 'backwards',
    })
  })
}

onMounted(() => {
  if (props.morph) morphWidths()
  const longest = Math.max(0, ...columns.value.map((column) => column.duration ?? 0))
  timer = setTimeout(() => emit('done'), longest)
})
onUnmounted(() => clearTimeout(timer))
</script>

<!--
  A number that arrives, or hides, like slot machine reels. It is decoration for the real value: the
  caller gives it the type styles, and keeps its own text out of sight until `done`.
-->
<template>
  <span
    ref="root"
    aria-hidden="true"
    class="flex h-[1lh] overflow-hidden whitespace-pre motion-reduce:hidden"
  >
    <template v-for="(column, index) in columns" :key="index">
      <span
        v-if="column.digits"
        data-testid="reel"
        :data-direction="column.direction"
        :data-duration="column.duration"
        class="relative h-[1lh] flex-none overflow-hidden [mask-image:linear-gradient(transparent,black_14%,black_86%,transparent)]"
      >
        <!-- Unseen: the new character sizes the reel, the old one gives the width to start from. -->
        <template v-if="morph">
          <span class="invisible">{{ column.char }}</span>
          <span data-previous class="invisible absolute top-0 left-0">{{ column.previous }}</span>
        </template>
        <span
          class="flex translate-y-(--roll-end) flex-col transition-[translate] ease-[cubic-bezier(0.3,0,0.15,1.08)] starting:translate-y-(--roll-start)"
          :class="morph && 'absolute inset-x-0 top-0 items-center'"
          :style="{
            '--roll-start': column.start,
            '--roll-end': column.end,
            transitionDuration: `${column.duration}ms`,
          }"
        >
          <span v-for="(digit, step) in column.digits" :key="step" class="h-[1lh]">{{
            digit
          }}</span>
        </span>
      </span>
      <span v-else class="flex-none">{{ column.char }}</span>
    </template>
  </span>
</template>
