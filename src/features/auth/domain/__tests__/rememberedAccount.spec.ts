import { describe, expect, it, vi } from 'vitest'
import { forgetAccountUseCase } from '../usecase/rememberedAccount'

const ACCOUNT = { userId: 'u1', name: 'Budi', email: 'budi@uangku.id' }

const OTHER = { userId: 'u2', name: 'Sari', email: 'sari@uangku.id' }

/** `signsInMeanwhile` is stored by another tab while the Secret Key is being forgotten. */
function setUp(account: typeof ACCOUNT | null, signsInMeanwhile?: typeof ACCOUNT) {
  const calls: string[] = []
  let stored = account
  const forget = forgetAccountUseCase(
    { find: () => stored, keep: vi.fn<() => void>(), drop: () => calls.push('account') },
    {
      forget: async (email) => {
        stored = signsInMeanwhile ?? stored
        calls.push(`key ${email}`)
      },
    },
    { dropUntrusted: async () => void calls.push('pin') },
    { drop: (userId) => calls.push(`offline ${userId}`) },
  )
  return { calls, forget }
}

describe('forgetting the remembered account', () => {
  it('takes what would still open it, and the account last', async () => {
    const { calls, forget } = setUp(ACCOUNT)

    await forget('u1')

    // The PIN goes once its Secret Key is gone, and a try that stops halfway can be made again.
    expect(calls).toEqual(['key budi@uangku.id', 'pin', 'offline u1', 'account'])
  })

  it('does nothing without one', async () => {
    const { calls, forget } = setUp(null)

    await forget('u1')

    expect(calls).toEqual([])
  })

  it('leaves another account than the one asked about alone', async () => {
    const { calls, forget } = setUp(OTHER)

    await forget('u1')

    expect(calls).toEqual([])
  })

  it('keeps the account another tab signed in to while it ran', async () => {
    const { calls, forget } = setUp(ACCOUNT, OTHER)

    await forget('u1')

    expect(calls).toEqual(['key budi@uangku.id', 'pin', 'offline u1'])
  })
})
