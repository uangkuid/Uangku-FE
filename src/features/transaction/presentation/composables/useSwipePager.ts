import { ref } from 'vue'
import { readSpring } from '@/core/designsystem/shared/useListMotion'

/** How far a pointer travels before a press becomes a drag, in px. */
const SLOP = 8
/** The share of the pager's width that a drag must cover to turn the page... */
const TURN_SHARE = 0.3
/** ...unless it is flicked at least this fast, in px per ms. */
const FLICK_SPEED = 0.4
/** A pointer that rests this long before it lifts has lost its speed, in ms. */
const REST = 100

/** -1 to the page before, 1 to the page after. */
export type PageStep = -1 | 1

interface SwipePagerOptions {
  canTurn: (step: PageStep) => boolean
  /** `offset` is how far the page had been dragged when the pointer let go, in px. */
  turn: (step: PageStep, offset: number) => void
}

/**
 * Lets a pager be dragged sideways by touch, pen or mouse, in the manner of Android's `ViewPager`:
 * the page follows the pointer, and on release either turns or springs back.
 *
 * Bind the handlers to the area that takes the drag, which needs `touch-action: pan-y` so that it
 * still scrolls the screen. `pager` is the element that moves. Render the neighbouring pages beside
 * the current one while `peeking`.
 */
export function useSwipePager(pager: () => HTMLElement | null, options: SwipePagerOptions) {
  const peeking = ref(false)

  let press: { id: number; x: number; y: number } | undefined
  let dragging = false
  let offset = 0
  let last = { x: 0, time: 0 }
  /** Positive to the right, in px per ms. */
  let speed = 0
  let returning: Animation | undefined
  /** The click that ends a mouse drag must not press what is under the pointer. */
  let dragged = false

  function springBack(element: HTMLElement, from: number) {
    if (typeof element.animate !== 'function') {
      peeking.value = false
      return
    }
    returning = element.animate(
      [{ translate: `${from}px` }, { translate: '0px' }],
      readSpring(element, '--motion-default-spatial'),
    )
    returning.onfinish = () => (peeking.value = false)
  }

  function release(step: PageStep | undefined) {
    press = undefined
    if (!dragging) return
    dragging = false
    dragged = true
    const element = pager()
    if (!element) return
    element.style.translate = ''
    if (step && options.canTurn(step)) {
      peeking.value = false
      options.turn(step, offset)
    } else {
      springBack(element, offset)
    }
  }

  function pointerdown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return
    press = { id: event.pointerId, x: event.clientX, y: event.clientY }
    last = { x: event.clientX, time: event.timeStamp }
    speed = 0
    dragging = false
    dragged = false
  }

  function pointermove(event: PointerEvent) {
    if (!press || event.pointerId !== press.id) return
    // Let go outside the area, before the press became a drag.
    if (!event.buttons) return release(undefined)

    const x = event.clientX - press.x
    if (!dragging) {
      const y = event.clientY - press.y
      if (Math.max(Math.abs(x), Math.abs(y)) < SLOP) return
      // Mostly vertical: not a swipe.
      if (Math.abs(y) >= Math.abs(x)) {
        press = undefined
        return
      }
      dragging = true
      returning?.cancel()
      peeking.value = true
      ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    }

    const elapsed = event.timeStamp - last.time
    if (elapsed > 0) {
      speed = (event.clientX - last.x) / elapsed
      last = { x: event.clientX, time: event.timeStamp }
    }
    // Past the first or last page, the drag meets resistance.
    offset = options.canTurn(x < 0 ? 1 : -1) ? x : x / 4
    const element = pager()
    if (element) element.style.translate = `${offset}px`
  }

  function pointerup(event: PointerEvent) {
    if (!press || event.pointerId !== press.id) return
    const step: PageStep = offset < 0 ? 1 : -1
    // Positive while the pointer carries on towards the next page, negative as it turns back.
    const flick = event.timeStamp - last.time > REST ? 0 : speed * -step
    const far = Math.abs(offset) > (pager()?.offsetWidth ?? 0) * TURN_SHARE
    const turns = flick >= FLICK_SPEED || (far && flick > -FLICK_SPEED)
    release(turns ? step : undefined)
  }

  function pointercancel(event: PointerEvent) {
    if (press && event.pointerId === press.id) release(undefined)
  }

  /** Listen in the capture phase. */
  function click(event: MouseEvent) {
    // A click from the keyboard has no `detail`, and never ends a drag.
    if (dragged && event.detail) {
      event.preventDefault()
      event.stopPropagation()
    }
    dragged = false
  }

  return { peeking, pointerdown, pointermove, pointerup, pointercancel, click }
}
