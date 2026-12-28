import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const persisted = vi.fn<() => Promise<boolean>>()
const persist = vi.fn<() => Promise<boolean>>()

beforeEach(() => {
  vi.resetModules()
  persisted.mockReset().mockResolvedValue(false)
  persist.mockReset().mockResolvedValue(true)
  Object.defineProperty(navigator, 'storage', {
    value: { persisted, persist },
    configurable: true,
  })
})
afterEach(() => void Reflect.deleteProperty(navigator, 'storage'))

const load = async () => (await import('../persistentStorage')).keepStorage

it('asks once per load', async () => {
  const keepStorage = await load()
  await Promise.all([keepStorage(), keepStorage()])
  await keepStorage()
  expect(persist).toHaveBeenCalledOnce()
})

it('does not ask for what it has', async () => {
  persisted.mockResolvedValue(true)
  await (
    await load()
  )()
  expect(persist).not.toHaveBeenCalled()
})

it('never fails', async () => {
  persist.mockRejectedValue(new Error('no'))
  await expect((await load())()).resolves.toBeUndefined()
  vi.resetModules()
  Reflect.deleteProperty(navigator, 'storage')
  await expect((await load())()).resolves.toBeUndefined()
})
