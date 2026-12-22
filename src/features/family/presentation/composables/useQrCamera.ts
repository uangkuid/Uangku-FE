import { onUnmounted, ref, type Ref } from 'vue'
import { decodeQr } from '../decodeQr'

/**
 * - `off`: not asked yet.
 * - `starting`: waiting for the browser (and the user's permission).
 * - `scanning`: the camera is on.
 * - `denied`: the user or the browser refused.
 * - `unavailable`: no camera, it is in use, or the page is not a secure context.
 */
export type CameraState = 'off' | 'starting' | 'scanning' | 'denied' | 'unavailable'

const SCAN_EVERY_MS = 200

/**
 * The device's camera, read for QR codes while it is on. `onCode` gets every code seen; it is the
 * caller's job to ignore repeats. The camera is released when the component goes away.
 */
export function useQrCamera(
  video: Readonly<Ref<HTMLVideoElement | null>>,
  onCode: (text: string) => void,
) {
  const state = ref<CameraState>('off')
  const canvas = document.createElement('canvas')
  let stream: MediaStream | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let gone = false

  function stop() {
    clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
  }

  function tick() {
    const text = video.value ? decodeQr(video.value, canvas) : null
    if (text) onCode(text)
    // `onCode` may have left the screen.
    if (stream) timer = setTimeout(tick, SCAN_EVERY_MS)
  }

  async function start() {
    if (state.value === 'starting' || state.value === 'scanning') return
    if (!navigator.mediaDevices?.getUserMedia) {
      state.value = 'unavailable'
      return
    }
    state.value = 'starting'
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })
      stream = opened
      // The screen was left while the browser was still asking.
      if (gone || !video.value) return stop()
      video.value.srcObject = opened
      await video.value.play()
      if (gone) return
      state.value = 'scanning'
      tick()
    } catch (error) {
      stop()
      const name = (error as { name?: string } | null)?.name
      state.value = name === 'NotAllowedError' ? 'denied' : 'unavailable'
    }
  }

  onUnmounted(() => {
    gone = true
    stop()
  })

  return { state, start }
}
