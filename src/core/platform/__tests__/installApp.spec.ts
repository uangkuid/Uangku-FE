import { afterEach, expect, it, vi } from 'vitest'
import { installApp, installWay, watchInstallOffer } from '../installApp'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'maxTouchPoints')
})

const agent = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value)
const touch = (value: number) =>
  Object.defineProperty(navigator, 'maxTouchPoints', { value, configurable: true })

it('explains it on an iPhone and an iPad only', () => {
  expect(installWay()).toBeNull()
  agent(IPHONE)
  expect(installWay()).toBe('share')
  agent(MAC)
  touch(0)
  expect(installWay()).toBeNull()
  touch(5)
  expect(installWay()).toBe('share')
})

it('has nothing to say once it is installed', () => {
  agent(IPHONE)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  expect(installWay()).toBeNull()
})

it('uses the offer of the browser once', async () => {
  watchInstallOffer()
  const prompt = vi.fn<() => Promise<unknown>>(async () => ({}))
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
  window.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect(installWay()).toBe('prompt')

  await installApp()
  await installApp()
  expect(prompt).toHaveBeenCalledOnce()
  expect(installWay()).toBeNull()
})
