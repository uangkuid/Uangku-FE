/**
 * The geometry of the profile photo crop, in plain numbers so it can be tested without a DOM.
 *
 * The crop window is a square of `window` px on screen. The picture is drawn `zoom` times as large as
 * the size that just covers the window (`zoom` 1 = fit the short side), and `center` is the point of
 * the picture, as a fraction of its width and height, that sits in the middle of the window.
 */
export interface CropState {
  /** 1 or more. */
  zoom: number
  /** Fractions 0..1 of the picture's width and height. */
  center: { x: number; y: number }
}

export interface Size {
  width: number
  height: number
}

export const MIN_ZOOM = 1
export const MAX_ZOOM = 4
/** The side, in px, of the picture that is uploaded. */
export const OUTPUT_SIZE = 512

export const initialCrop = (): CropState => ({ zoom: 1, center: { x: 0.5, y: 0.5 } })

/** Screen px per picture px when the short side fills the window. */
function baseScale(image: Size, window: number) {
  return window / Math.min(image.width, image.height)
}

/** The square of the picture, in picture px, that the crop window shows. */
export function sourceRect(image: Size, crop: CropState) {
  const side = Math.min(image.width, image.height) / crop.zoom
  return {
    x: crop.center.x * image.width - side / 2,
    y: crop.center.y * image.height - side / 2,
    side,
  }
}

/** Keeps the zoom in range and the window inside the picture, so no gap ever shows. */
export function clampCrop(image: Size, crop: CropState): CropState {
  const zoom = Math.min(Math.max(crop.zoom, MIN_ZOOM), MAX_ZOOM)
  const side = Math.min(image.width, image.height) / zoom
  const halfX = side / 2 / image.width
  const halfY = side / 2 / image.height
  return {
    zoom,
    center: {
      x: Math.min(Math.max(crop.center.x, halfX), 1 - halfX),
      y: Math.min(Math.max(crop.center.y, halfY), 1 - halfY),
    },
  }
}

/** Moves the picture by a drag of (`dx`, `dy`) screen px: the picture follows the pointer. */
export function pan(image: Size, crop: CropState, window: number, dx: number, dy: number) {
  const scale = baseScale(image, window) * crop.zoom
  return clampCrop(image, {
    zoom: crop.zoom,
    center: {
      x: crop.center.x - dx / scale / image.width,
      y: crop.center.y - dy / scale / image.height,
    },
  })
}

/** Changes the zoom around the window's middle. */
export function zoomTo(image: Size, crop: CropState, zoom: number) {
  return clampCrop(image, { zoom, center: crop.center })
}
