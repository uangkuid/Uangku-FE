import { OUTPUT_SIZE, sourceRect, type CropState } from './photoCrop'

/** What the profile photo picker accepts. SVG is left out on purpose: see `docs/api-contract.md` §4.8. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/gif']

/**
 * Everything that touches the browser's image APIs, apart from the crop sheet's pointer handling, so
 * unit tests mock this one module (jsdom has neither `createImageBitmap` nor a canvas).
 *
 * The photo is drawn from an `ImageBitmap` onto a canvas, never through an `<img>` with a `blob:`
 * URL, which the Content-Security-Policy does not allow.
 */
export async function decodePhoto(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file)
}

/** Draws the picture and the crop into `canvas`, whose size is the crop window. */
export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: CropState) {
  const context = canvas.getContext('2d')
  if (!context) return
  const { x, y, side } = sourceRect(image, crop)
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, x, y, side, side, 0, 0, canvas.width, canvas.height)
}

/** The cropped square as a JPEG of `OUTPUT_SIZE` px, small enough for the server's 2 MB limit. */
export function exportCrop(image: ImageBitmap, crop: CropState): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = OUTPUT_SIZE
  canvas.height = OUTPUT_SIZE
  drawCrop(canvas, image, crop)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))),
      'image/jpeg',
      0.9,
    )
  })
}
