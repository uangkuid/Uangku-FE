<script setup lang="ts">
const { tag = 'ul' } = defineProps<{
  tag?: string
}>()

interface Box {
  left: string
  top: string
  width: string
  height: string
}

/** Where every item was before the current removal. */
let boxes: Map<Element, Box> | null = null

// The leave transition is `!`: pinned to whole pixels, a leaving item can look moved by a fraction,
// and the move class would take over its fade.
//
// A leaving item is taken out of the flow so the others can slide into its place, and has to be
// told where it was. All are measured at the first one: once it is out, the rest have shifted.
function pin(element: Element) {
  if (!boxes) {
    boxes = new Map(
      Array.from(element.parentElement?.children ?? [], (child) => {
        const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = child as HTMLElement
        const box = {
          left: `${offsetLeft}px`,
          top: `${offsetTop}px`,
          width: `${offsetWidth}px`,
          height: `${offsetHeight}px`,
        }
        return [child, box]
      }),
    )
    queueMicrotask(() => (boxes = null))
  }
  Object.assign((element as HTMLElement).style, boxes.get(element))
}
</script>

<!--
  A list whose items fade in and out while the others slide to their new places. Every item is one
  keyed element, and the `class` of the caller lays them out.
-->
<template>
  <TransitionGroup
    :tag="tag"
    class="relative"
    move-class="[transition:transform_var(--motion-default-spatial)]"
    enter-active-class="[transition:opacity_var(--motion-default-effects),scale_var(--motion-default-spatial)]"
    enter-from-class="scale-90 opacity-0"
    leave-active-class="pointer-events-none absolute [transition:opacity_var(--motion-fast-effects),scale_var(--motion-fast-effects)]!"
    leave-to-class="scale-90 opacity-0"
    @before-leave="pin"
  >
    <slot />
  </TransitionGroup>
</template>
