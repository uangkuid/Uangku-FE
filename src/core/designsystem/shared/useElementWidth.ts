import { onUnmounted, ref, watch, type Ref } from 'vue'

/**
 * The width of an element in px, for a layout that depends on the room it has rather than on the
 * window's. Infinity until it is known, and in jsdom.
 */
export function useElementWidth(element: Readonly<Ref<HTMLElement | null>>) {
  const width = ref(Infinity)
  const observer =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(([entry]) => (width.value = entry!.contentRect.width))
  watch(
    element,
    (now) => {
      observer?.disconnect()
      if (now) observer?.observe(now)
    },
    { immediate: true, flush: 'post' },
  )
  onUnmounted(() => observer?.disconnect())
  return width
}
