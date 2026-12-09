/**
 * A `navigator.locks` for jsdom, which has none: one queue per lock name, like the browser's
 * exclusive locks shared by an origin's tabs. Returns a function that removes it again.
 */
export function installFakeWebLocks(): () => void {
  const tails = new Map<string, Promise<unknown>>()
  const locks = {
    request(name: string, task: () => Promise<unknown>) {
      const run = (tails.get(name) ?? Promise.resolve()).then(task, task)
      tails.set(
        name,
        run.catch(() => undefined),
      )
      return run
    },
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  return () => {
    Reflect.deleteProperty(navigator, 'locks')
  }
}
