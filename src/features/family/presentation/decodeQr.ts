import jsQR from 'jsqr'

/** Frames wider than this are scaled down: decoding stays quick and a QR held up is still sharp. */
const MAX_WIDTH = 960

/**
 * Reads a QR code from the camera's current picture, or null when there is none. The work is done on
 * this device: no picture leaves it.
 */
export function decodeQr(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  const { videoWidth, videoHeight } = video
  if (!videoWidth || !videoHeight) return null
  const scale = Math.min(1, MAX_WIDTH / videoWidth)
  canvas.width = Math.round(videoWidth * scale)
  canvas.height = Math.round(videoHeight * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  return jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data || null
}
