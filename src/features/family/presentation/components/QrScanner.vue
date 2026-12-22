<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue'
import { useQrCamera } from '@/features/family/presentation/composables/useQrCamera'
import IconCamera from '@/core/designsystem/icons/IconCamera.vue'
import IconCameraOff from '@/core/designsystem/icons/IconCameraOff.vue'
import OraButton from '@/core/designsystem/button/OraButton.vue'

/** A code that was just reported is not reported again for this long. */
const REPEAT_AFTER_MS = 3000

const { busy = false } = defineProps<{
  /** The last code is being looked up: what the camera sees meanwhile is ignored. */
  busy?: boolean
}>()

const emit = defineEmits<{ scan: [text: string] }>()

const titleId = useId()
const video = useTemplateRef('video')
let last = { text: '', at: 0 }

const { state, start } = useQrCamera(video, (text) => {
  if (busy || (text === last.text && Date.now() - last.at < REPEAT_AFTER_MS)) return
  last = { text, at: Date.now() }
  emit('scan', text)
})

const live = computed(() => state.value === 'scanning')
const failed = computed(() => state.value === 'denied' || state.value === 'unavailable')

const status = computed(() => {
  if (live.value) {
    return {
      text: busy ? 'Reading the invitation…' : 'Find a code to scan',
      color: 'bg-neutral-900/72 text-white',
    }
  }
  if (state.value === 'denied') {
    return { text: 'Camera access blocked', color: 'bg-error-container text-on-error-container' }
  }
  if (state.value === 'unavailable') {
    return { text: 'No camera', color: 'bg-error-container text-on-error-container' }
  }
  return { text: 'Camera is off', color: 'bg-white/14 text-white' }
})

const help = computed(() => {
  if (state.value === 'denied') {
    return {
      title: 'Uangku can’t use your camera',
      text: 'Allow camera access in your browser’s site settings, then try again. You can also enter an invite code instead.',
    }
  }
  if (state.value === 'unavailable') {
    return {
      title: 'No camera to scan with',
      text: 'None was found, or another app is using it. You can enter an invite code instead.',
    }
  }
  return {
    title: 'Turn on your camera to scan',
    text: 'Your browser will ask for permission. The camera is used only to read the QR code.',
  }
})

const corners = [
  'top-0 left-0',
  'top-0 right-0 rotate-90',
  'right-0 bottom-0 rotate-180',
  'bottom-0 left-0 -rotate-90',
]
</script>

<!--
  The camera view of a QR scanner. It stays dark in both themes. The camera is opened only when the
  user asks for it, and pictures are read on this device.
-->
<template>
  <section
    :aria-labelledby="titleId"
    class="relative flex min-h-130 flex-1 flex-col overflow-hidden rounded-corner-xxl bg-neutral-900 text-white max-sm:min-h-100 max-sm:rounded-card lg:min-h-160"
  >
    <h2 :id="titleId" class="sr-only">Camera</h2>

    <video
      ref="video"
      muted
      playsinline
      aria-hidden="true"
      class="absolute inset-0 size-full object-cover"
      :class="!live && 'invisible'"
    ></video>

    <div
      v-if="live"
      aria-hidden="true"
      class="absolute top-1/2 left-1/2 size-70 -translate-1/2 text-white max-sm:size-62"
    >
      <svg
        v-for="corner in corners"
        :key="corner"
        class="absolute size-14"
        :class="corner"
        viewBox="0 0 56 56"
        fill="none"
        stroke="currentColor"
        stroke-width="6"
        stroke-linecap="round"
      >
        <path d="M4 52V28A24 24 0 0 1 28 4h24" />
      </svg>
      <span
        class="absolute inset-x-4 top-1/2 h-0.75 animate-scan rounded-full bg-primary-container shadow-[0_0_18px_4px] shadow-primary-container/70 motion-reduce:animate-none"
      ></span>
    </div>

    <div class="relative flex justify-center px-6 pt-7">
      <span
        role="status"
        class="inline-flex min-h-10 items-center gap-2 rounded-corner-md px-4 text-center text-label-large font-semibold"
        :class="status.color"
      >
        {{ status.text }}
      </span>
    </div>

    <div
      v-if="!live"
      class="relative flex flex-1 flex-col items-center justify-center gap-5 p-8 text-center"
    >
      <span
        aria-hidden="true"
        class="flex size-22 items-center justify-center rounded-corner-xl-inc"
        :class="failed ? 'bg-error-container text-on-error-container' : 'bg-white/12'"
      >
        <component :is="failed ? IconCameraOff : IconCamera" class="size-10" />
      </span>
      <div class="flex max-w-90 flex-col gap-2">
        <span class="text-title-large font-semibold">{{ help.title }}</span>
        <span class="text-body-medium text-white/78">{{ help.text }}</span>
      </div>
      <OraButton
        size="m"
        class="bg-primary-container! text-on-primary-container!"
        :disabled="state === 'starting'"
        @click="start"
      >
        <IconCamera class="size-5.5!" />
        {{ failed ? 'Try again' : 'Allow camera' }}
      </OraButton>
    </div>
  </section>
</template>
