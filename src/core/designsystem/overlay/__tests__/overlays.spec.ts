import { describe, it, expect } from 'vitest'

import { createPinia, setActivePinia } from 'pinia'
import { useOverlayStore } from '../overlays'

describe('overlays', () => {
  it('closes every layer, the top one first', () => {
    setActivePinia(createPinia())
    const store = useOverlayStore()
    const closed: string[] = []
    const removers: Record<string, () => void> = {}
    for (const name of ['sheet', 'dialog']) {
      removers[name] = store.push(() => {
        closed.push(name)
        removers[name]!()
      })
    }

    store.closeAll()

    expect(closed).toEqual(['dialog', 'sheet'])
    expect(store.isOpen).toBe(false)
  })
})
