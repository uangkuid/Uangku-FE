import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWorker extends EventTarget {
  state = 'installing'
  postMessage = vi.fn<(message: unknown) => void>()
  become(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  active: FakeWorker | null = null
  find() {
    this.installing = new FakeWorker()
    this.dispatchEvent(new Event('updatefound'))
    return this.installing
  }
}

let registration: FakeRegistration
let container: EventTarget & { controller: FakeWorker | null; register: () => Promise<unknown> }
const loadScreens = vi.fn<() => void>()

/** A fresh copy of the module, as after a page load. */
async function open() {
  vi.resetModules()
  const module = await import('../serviceWorker')
  await module.registerServiceWorker(loadScreens)
  return module
}

beforeEach(() => {
  vi.stubEnv('PROD', true)
  loadScreens.mockClear()
  registration = new FakeRegistration()
  container = Object.assign(new EventTarget(), {
    controller: null as FakeWorker | null,
    register: async () => registration,
  })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
})

afterEach(() => {
  vi.unstubAllEnvs()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('registerServiceWorker', () => {
  it('does not take the first version for a new one', async () => {
    registration.installing = new FakeWorker()
    const { updateReady } = await open()

    registration.installing.become('installed')

    expect(updateReady.value).toBe(false)
  })

  it('offers a new version, also after one that failed to install', async () => {
    container.controller = registration.active = new FakeWorker()
    const { updateReady } = await open()

    registration.find().become('redundant')
    expect(updateReady.value).toBe(false)

    registration.find().become('installed')
    expect(updateReady.value).toBe(true)
    expect(loadScreens).toHaveBeenCalledOnce()
  })

  it('offers one that was already waiting, and only lets it in when told to', async () => {
    container.controller = registration.active = new FakeWorker()
    const waiting = (registration.waiting = new FakeWorker())
    const { applyUpdate, updateReady } = await open()

    expect(updateReady.value).toBe(true)
    expect(waiting.postMessage).not.toHaveBeenCalled()

    applyUpdate()
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('offers a reload when another tab let the new version in', async () => {
    container.controller = registration.active = new FakeWorker()
    const { updateReady } = await open()

    container.dispatchEvent(new Event('controllerchange'))

    expect(updateReady.value).toBe(true)
  })
})
