import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import QrScanner from '../QrScanner.vue'

const { decodeQr } = vi.hoisted(() => ({ decodeQr: vi.fn<() => string | null>() }))
vi.mock('@/features/family/presentation/decodeQr', () => ({ decodeQr }))

const stopTrack = vi.fn<() => void>()
const getUserMedia = vi.fn<() => Promise<MediaStream>>()

beforeEach(() => {
  vi.useFakeTimers()
  decodeQr.mockReset().mockReturnValue(null)
  stopTrack.mockReset()
  getUserMedia.mockReset().mockResolvedValue({
    getTracks: () => [{ stop: stopTrack }],
  } as unknown as MediaStream)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  })
  // jsdom plays no video.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true,
    writable: true,
    value: null,
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function open() {
  const wrapper = mount(QrScanner)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  return wrapper
}

describe('QrScanner', () => {
  it('leaves the camera alone until the user asks for it', () => {
    const wrapper = mount(QrScanner)

    expect(getUserMedia).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Camera is off')
  })

  it('reports a code once, not on every picture of it', async () => {
    const wrapper = await open()
    decodeQr.mockReturnValue('frame-1')

    await vi.advanceTimersByTimeAsync(1000)

    expect(wrapper.emitted('scan')).toEqual([['frame-1']])
  })

  it('ignores what it sees while the last code is being looked up', async () => {
    const wrapper = await open()
    await wrapper.setProps({ busy: true })
    decodeQr.mockReturnValue('frame-1')

    await vi.advanceTimersByTimeAsync(1000)

    expect(wrapper.emitted('scan')).toBeUndefined()
  })

  it('releases the camera when the screen is left', async () => {
    const wrapper = await open()

    wrapper.unmount()

    expect(stopTrack).toHaveBeenCalled()
  })

  it('says how to go on when the camera is refused', async () => {
    getUserMedia.mockRejectedValue(new DOMException('no', 'NotAllowedError'))

    const wrapper = await open()

    expect(wrapper.text()).toContain('Camera access blocked')
    expect(wrapper.text()).toContain('enter an invite code')
  })

  it('says so when there is no camera', async () => {
    getUserMedia.mockRejectedValue(new DOMException('no', 'NotFoundError'))

    const wrapper = await open()

    expect(wrapper.text()).toContain('No camera to scan with')
  })
})
