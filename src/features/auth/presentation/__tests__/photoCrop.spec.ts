import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, clampCrop, initialCrop, pan, sourceRect, zoomTo } from '../photoCrop'

const WIDE = { width: 2000, height: 1000 }
const WINDOW = 280

describe('photoCrop', () => {
  it('starts with the short side filling the window, in the middle', () => {
    expect(sourceRect(WIDE, initialCrop())).toEqual({ x: 500, y: 0, side: 1000 })
  })

  it('zooming in shows a smaller square around the same centre', () => {
    const crop = zoomTo(WIDE, initialCrop(), 2)

    expect(sourceRect(WIDE, crop)).toEqual({ x: 750, y: 250, side: 500 })
  })

  it('keeps the zoom between 1 and the maximum', () => {
    expect(zoomTo(WIDE, initialCrop(), 0.2).zoom).toBe(1)
    expect(zoomTo(WIDE, initialCrop(), 99).zoom).toBe(MAX_ZOOM)
  })

  it('moves the picture with the pointer, and never past its edge', () => {
    const zoomed = zoomTo(WIDE, initialCrop(), 2)

    // 2x zoom of a 1000 px side in a 280 px window: 0.56 screen px per picture px.
    const moved = pan(WIDE, zoomed, WINDOW, 56, 0)
    expect(moved.center.x).toBeCloseTo(0.5 - 100 / 2000)

    const farRight = pan(WIDE, zoomed, WINDOW, -100000, 100000)
    expect(sourceRect(WIDE, farRight)).toEqual({ x: 1500, y: 0, side: 500 })
  })

  it('cannot move a picture that has no room to move', () => {
    const crop = pan({ width: 800, height: 800 }, initialCrop(), WINDOW, 50, 50)

    expect(crop.center).toEqual({ x: 0.5, y: 0.5 })
  })

  it('pulls a window that was left outside back in when the zoom drops', () => {
    const corner = clampCrop(WIDE, { zoom: 4, center: { x: 0, y: 0 } })
    const out = zoomTo(WIDE, corner, 1)

    // Zoomed out, the square is as large as the short side, and the window stays inside the picture.
    expect(sourceRect(WIDE, out)).toEqual({ x: 0, y: 0, side: 1000 })
  })
})
