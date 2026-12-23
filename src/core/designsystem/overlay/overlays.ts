import { computed, shallowRef } from 'vue'
import { defineStore } from 'pinia'

interface Layer {
  close: () => void
  /** While true, Back leaves it open. */
  held?: () => boolean
}

/**
 * The overlays that are open over the current screen, the one on top last. While there is one,
 * `App.vue` makes the page inert and Back closes the top layer instead of navigating.
 */
export const useOverlayStore = defineStore('overlays', () => {
  const layers = shallowRef<Layer[]>([])
  const isOpen = computed(() => layers.value.length > 0)

  /** Adds a layer and returns the function that removes it, which `close` should end up calling. */
  function push(close: () => void, held?: () => boolean) {
    const layer = { close, held }
    layers.value = [...layers.value, layer]
    return () => {
      layers.value = layers.value.filter((other) => other !== layer)
    }
  }

  /** What Back does; a layer that is held stays. */
  function closeTop() {
    const top = layers.value[layers.value.length - 1]
    if (!top?.held?.()) top?.close()
  }

  /** Closes every layer, held or not, top first, e.g. before a navigation that must not be held back. */
  function closeAll() {
    for (const layer of [...layers.value].reverse()) layer.close()
  }

  return { isOpen, push, closeTop, closeAll }
})
