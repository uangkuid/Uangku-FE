<script setup lang="ts">
import { computed } from 'vue'
import qrcode from 'qrcode-generator'

const props = defineProps<{ text: string }>()

/** Quiet zone, in modules, that a scanner needs around the code. */
const MARGIN = 2

/**
 * The code's dark modules as one path, drawn in a `viewBox` of module units. Made here, as shapes,
 * rather than as an `<img>` or a data URL, which the Content-Security-Policy would block.
 */
const drawing = computed(() => {
  try {
    // Error correction `L` keeps the code as small as it can be: the frame carries a sealed key.
    const code = qrcode(0, 'L')
    code.addData(props.text)
    code.make()
    const size = code.getModuleCount()
    let d = ''
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (code.isDark(row, col)) d += `M${col + MARGIN} ${row + MARGIN}h1v1h-1z`
      }
    }
    return { size: size + MARGIN * 2, d }
  } catch {
    // Too long for any QR code: nothing is drawn, and the typed code remains.
    return null
  }
})
</script>

<template>
  <svg
    v-if="drawing"
    :viewBox="`0 0 ${drawing.size} ${drawing.size}`"
    fill="currentColor"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    <path :d="drawing.d" />
  </svg>
</template>
