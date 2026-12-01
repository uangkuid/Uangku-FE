import { computed, ref } from 'vue'

/** How far a bottom sheet has to be pulled down to close, in px. */
const CLOSE_DISTANCE = 96

/**
 * The drag handle of a bottom sheet. Bind the pointer handlers to the handle and `style` to the
 * sheet, and turn the sheet's transition off while `dragging`.
 */
export function useDragToClose(close: () => void) {
  /** How far the handle has pulled the sheet down, in px. */
  const offset = ref(0)
  const startY = ref<number>()
  let dragged = false

  function pointerdown(event: PointerEvent) {
    startY.value = event.clientY
    dragged = false
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  }

  function pointermove(event: PointerEvent) {
    if (startY.value === undefined) return
    offset.value = Math.max(event.clientY - startY.value, 0)
    if (offset.value > 4) dragged = true
  }

  function pointerup() {
    if (startY.value === undefined) return
    startY.value = undefined
    if (offset.value > CLOSE_DISTANCE) close()
    else offset.value = 0
  }

  return {
    dragging: computed(() => startY.value !== undefined),
    style: computed(() =>
      offset.value ? { transform: `translateY(${offset.value}px)` } : undefined,
    ),
    handlers: { pointerdown, pointermove, pointerup, pointercancel: pointerup },
    /** A press without a drag, for a handle that closes on it. */
    press() {
      if (!dragged) close()
      dragged = false
    },
    /** For a sheet that stays mounted after closing. */
    reset() {
      offset.value = 0
    },
  }
}
