import { describe, expect, it, vi } from 'vitest'
import qrcode from 'qrcode-generator'
import { decodeQr } from '../decodeQr'

/** The pixels a camera would give for this text's QR: dark modules on white, with a quiet zone. */
function picture(text: string, scale = 4) {
  const qr = qrcode(0, 'L')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const size = (count + 8) * scale
  const data = new Uint8ClampedArray(size * size * 4).fill(255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / scale) - 4
      const column = Math.floor(x / scale) - 4
      const inside = row >= 0 && column >= 0 && row < count && column < count
      if (inside && qr.isDark(row, column)) data.set([0, 0, 0], (y * size + x) * 4)
    }
  }
  return { data, width: size, height: size }
}

function camera(image: ReturnType<typeof picture>) {
  const context = { drawImage: vi.fn<() => void>(), getImageData: () => image }
  const canvas = { width: 0, height: 0, getContext: () => context }
  const video = { videoWidth: image.width, videoHeight: image.height }
  return {
    video: video as unknown as HTMLVideoElement,
    canvas: canvas as unknown as HTMLCanvasElement,
  }
}

describe('decodeQr', () => {
  it('reads the text of a QR as this app draws it, as long as an invitation', () => {
    const frame = `UKF1.${'aZ09-_'.repeat(60)}`
    const { video, canvas } = camera(picture(frame))

    expect(decodeQr(video, canvas)).toBe(frame)
  })

  it('has nothing to say about a picture without a code, or before there is a picture', () => {
    const blank = { data: new Uint8ClampedArray(100 * 100 * 4).fill(255), width: 100, height: 100 }
    const { video, canvas } = camera(blank)
    expect(decodeQr(video, canvas)).toBeNull()

    const starting = { videoWidth: 0, videoHeight: 0 } as HTMLVideoElement
    expect(decodeQr(starting, canvas)).toBeNull()
  })
})
