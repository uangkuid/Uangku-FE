<script setup lang="ts">
import { inject, provide } from 'vue'
import { useDragToClose } from '../shared/useDragToClose'
import { SHEET_LEVEL, sheetTop } from './sheetLevel'

const props = defineProps<{
  /** Id of the heading, which names the dialog. */
  titleId: string
  title: string
  /** Small line above the title that says where the sheet belongs. */
  overline: string
  /** Another sheet is stacked on top: this one dims and stops reacting. */
  covered?: boolean
  /**
   * How many sheets are under this one, which lowers a phone's bottom sheet so that the one under it
   * shows. A sheet rendered inside another one knows it by itself.
   */
  level?: number
}>()

const level = props.level ?? inject(SHEET_LEVEL, 0)
provide(SHEET_LEVEL, level + 1)

const emit = defineEmits<{
  /** The dimmed sheet was clicked. */
  uncover: []
  /** The handle of a phone's bottom sheet was pulled down. */
  dismiss: []
}>()

const { dragging, style, handlers, reset } = useDragToClose(() => {
  emit('dismiss')
  reset()
})
</script>

<!--
  M3 modal side sheet, detached from the window edges; on a phone, a bottom sheet with a drag handle
  that takes the whole height, however little it holds.
  The caller sizes the side sheet, draws the scrim and moves it in and out: along `sm:translate-x-*`
  and, on a phone, `max-sm:translate-y-*`, with `transform` in the same transition for the drag.
  Slots: `action` (header), `title-end`, default (scrolls) and `footer`.
-->
<template>
  <section
    role="dialog"
    aria-modal="true"
    :aria-labelledby="titleId"
    class="absolute flex flex-col overflow-hidden bg-surface-container-low shadow-elevation-3 max-sm:inset-x-0 max-sm:bottom-0 max-sm:h-[calc(100%-var(--sheet-top))] max-sm:w-full max-sm:rounded-t-corner-xl sm:top-4 sm:right-4 sm:bottom-4 sm:rounded-corner-xl-inc"
    :style="[style, { '--sheet-top': sheetTop(level) }]"
    :class="dragging && 'transition-none!'"
  >
    <div class="flex min-h-0 flex-1 flex-col" :inert="covered || undefined">
      <!-- Keyboard users dismiss with Escape or a button in the sheet. -->
      <div
        aria-hidden="true"
        data-testid="sheet-handle"
        class="flex h-8 flex-none cursor-grab touch-none items-start justify-center pt-2.5 active:cursor-grabbing sm:hidden"
        :class="covered && 'opacity-0'"
        v-on="handlers"
      >
        <span class="h-1 w-9 rounded-full bg-on-surface-variant/40"></span>
      </div>
      <header
        class="flex items-center justify-between gap-3 pt-6 pr-6 pb-3 pl-7 max-sm:gap-1 max-sm:pt-0 max-sm:pr-3 max-sm:pl-5"
      >
        <div class="flex min-w-0 flex-col gap-0.5">
          <span v-if="overline" class="text-[13px] leading-4.5 font-medium text-on-surface-variant">
            {{ overline }}
          </span>
          <div class="flex flex-wrap items-center gap-x-3">
            <h2 :id="titleId" class="font-display text-headline-medium font-bold tracking-[-0.5px]">
              {{ title }}
            </h2>
            <slot name="title-end" />
          </div>
        </div>
        <slot name="action" />
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto max-sm:*:px-4!">
        <slot />
      </div>
      <div class="contents max-sm:[&>footer]:px-4!">
        <slot name="footer" />
      </div>
    </div>

    <div
      aria-hidden="true"
      data-testid="sheet-dim"
      class="absolute inset-0 z-10 bg-scrim [transition:opacity_var(--motion-slow-effects)]"
      :class="covered ? 'opacity-14' : 'pointer-events-none opacity-0'"
      @click="$emit('uncover')"
    ></div>
  </section>
</template>
