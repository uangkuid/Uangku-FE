import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection, reportAnswer, reportNoAnswer } from '../connection'
import { PROBE_INTERVAL_MS, watchConnection } from '../watchConnection'
import { envelope, stubFetch } from './fakeFetch'

let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  stop = watchConnection()
})

afterEach(() => {
  stop()
  reportAnswer()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('watchConnection', () => {
  it('asks again until the backend answers, and then stops', async () => {
    let up = false
    const fetchMock = stubFetch(() => (up ? { body: envelope([]) } : new TypeError('no network')))
    reportNoAnswer()

    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS)
    expect(connection.value).toBe('unreachable')

    up = true
    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS)
    expect(connection.value).toBe('online')

    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS * 3)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('follows the device, and asks nothing while it has no network', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope([]) }))
    reportNoAnswer()

    window.dispatchEvent(new Event('offline'))
    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS * 2)
    expect(connection.value).toBe('offline')
    expect(fetchMock).not.toHaveBeenCalled()

    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)
    expect(connection.value).toBe('online')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
