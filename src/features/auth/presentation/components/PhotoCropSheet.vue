<script setup lang="ts">
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  useId,
  useTemplateRef,
  watch,
} from 'vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import OraSlider from '@/core/designsystem/slider/OraSlider.vue'
import { useChangePhoto } from '@/features/auth/presentation/composables/useChangePhoto'
import { drawCrop, exportCrop } from '@/features/auth/presentation/photoCanvas'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  initialCrop,
  pan,
  zoomTo,
  type CropState,
} from '@/features/auth/presentation/photoCrop'

const { image } = defineProps<{ image: ImageBitmap }>()
const emit = defineEmits<{ close: [] }>()

/** Side of the crop window in px; the canvas is drawn at this size. */
const WINDOW = 280
const KEY_STEP = 12

const { upload, pending, failure } = useChangePhoto()
const canvas = useTemplateRef('canvas')
const crop = shallowRef<CropState>(initialCrop())
const dragFrom = ref<{ x: number; y: number } | null>(null)
const encodeFailed = ref(false)

const zoom = computed({
  get: () => crop.value.zoom,
  set: (value: number) => (crop.value = zoomTo(image, crop.value, value)),
})

function redraw() {
  if (canvas.value) drawCrop(canvas.value, image, crop.value)
}

const titleId = useId()
// Focus goes to the picture, so the arrow keys work at once, and returns to where it was on close.
const opener = document.activeElement as HTMLElement | null
onMounted(() => {
  redraw()
  canvas.value?.focus({ preventScroll: true })
})
onUnmounted(() => {
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})
watch(crop, redraw)

function onPointerDown(event: PointerEvent) {
  if (pending.value) return
  dragFrom.value = { x: event.clientX, y: event.clientY }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  const from = dragFrom.value
  if (!from) return
  crop.value = pan(image, crop.value, WINDOW, event.clientX - from.x, event.clientY - from.y)
  dragFrom.value = { x: event.clientX, y: event.clientY }
}

function onPointerUp() {
  dragFrom.value = null
}

function onWheel(event: WheelEvent) {
  zoom.value = crop.value.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)
}

/** Arrow keys move the picture and + and - zoom, for people without a pointer. */
function onKeydown(event: KeyboardEvent) {
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [KEY_STEP, 0],
    ArrowRight: [-KEY_STEP, 0],
    ArrowUp: [0, KEY_STEP],
    ArrowDown: [0, -KEY_STEP],
  }
  const move = moves[event.key]
  if (move) {
    crop.value = pan(image, crop.value, WINDOW, move[0], move[1])
  } else if (event.key === '+' || event.key === '=') {
    zoom.value = crop.value.zoom + 0.25
  } else if (event.key === '-') {
    zoom.value = crop.value.zoom - 0.25
  } else {
    return
  }
  event.preventDefault()
}

async function save() {
  if (pending.value) return
  encodeFailed.value = false
  let photo: Blob
  try {
    photo = await exportCrop(image, crop.value)
  } catch {
    encodeFailed.value = true
    return
  }
  if (await upload(photo)) emit('close')
}
</script>

<!--
  Crops a picked photo to the square that becomes the profile photo: drag to move, slider, wheel or
  + and - to zoom. The second level of the My Account sheet stack, like the category list over the
  new transaction form: it slides in beside My Account, which steps back and stays in view (a
  bottom sheet over it on a phone). For `OraOverlay`.
-->
<template>
  <div ref="root" class="fixed inset-0 z-50 overflow-clip" @keydown.esc.stop="emit('close')">
    <!-- Dims My Account a little more; clicking anywhere outside the sheet goes back. -->
    <div
      aria-hidden="true"
      data-testid="scrim"
      class="absolute inset-0 bg-scrim opacity-8 [transition:opacity_var(--motion-slow-effects)] starting:opacity-0 sheet-leaving:opacity-0"
      @click="emit('close')"
    ></div>

    <OraSheet
      :title-id="titleId"
      title="Change photo"
      overline="My Account"
      tabindex="-1"
      class="w-[min(460px,calc(100%-32px))] outline-none [transition:translate_var(--motion-default-spatial),transform_var(--motion-default-spatial)] max-sm:h-[calc(100%-64px)] max-sm:max-h-[calc(100%-64px)]! max-sm:starting:translate-y-full max-sm:sheet-leaving:translate-y-full sm:starting:translate-x-[calc(100%+32px)] sm:sheet-leaving:translate-x-[calc(100%+32px)]"
      @dismiss="emit('close')"
    >
      <span
        aria-hidden="true"
        class="absolute top-1/2 left-2 -mt-5 h-10 w-1 rounded-full bg-outline-variant max-sm:hidden"
      ></span>

      <!-- On a phone the sheet is tall, like the category list: the crop sits in the middle of it. -->
      <div
        class="flex flex-col items-center gap-5 px-7 pt-2 pb-6 max-sm:min-h-full max-sm:justify-center"
      >
        <div class="relative size-70 touch-none overflow-hidden rounded-corner-lg bg-surface-dim">
          <canvas
            ref="canvas"
            :width="WINDOW"
            :height="WINDOW"
            tabindex="0"
            role="img"
            aria-label="Photo preview. Drag or use the arrow keys to move it, plus and minus to zoom."
            class="size-70 cursor-grab touch-none focus-ring active:cursor-grabbing"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @wheel.prevent="onWheel"
            @keydown="onKeydown"
          ></canvas>
          <!-- The circle that the avatar will show; everything outside it is dimmed. -->
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_200px_rgb(0_0_0/0.5)]"
          ></div>
        </div>

        <div class="w-full max-w-70">
          <OraSlider
            v-model="zoom"
            label="Zoom"
            :min="MIN_ZOOM"
            :max="MAX_ZOOM"
            :step="0.05"
            :disabled="pending"
            :format="(value: number) => `${value.toFixed(1)}×`"
          />
        </div>

        <p v-if="failure || encodeFailed" role="alert" class="text-body-medium text-error">
          {{ encodeFailed ? "That photo couldn't be prepared. Try another one." : failure }}
        </p>
      </div>

      <template #footer>
        <footer class="flex gap-3 px-6 pt-4 pb-6 *:flex-1">
          <OraButton
            variant="outlined"
            size="m"
            class="border-outline!"
            :disabled="pending"
            @click="emit('close')"
          >
            Cancel
          </OraButton>
          <OraButton size="m" :disabled="pending" :aria-busy="pending" @click="save">
            {{ pending ? 'Saving…' : 'Save' }}
          </OraButton>
        </footer>
      </template>
    </OraSheet>
  </div>
</template>
