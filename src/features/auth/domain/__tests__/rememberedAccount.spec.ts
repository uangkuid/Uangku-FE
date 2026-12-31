import { describe, expect, it, vi } from 'vitest'
import { forgetAccountUseCase } from '../usecase/rememberedAccount'

const ACCOUNT = { userId: 'u1', name: 'Budi', email: 'budi@uangku.id' }

function setUp(account: typeof ACCOUNT | null) {
  const calls: string[] = []
  const forget = forgetAccountUseCase(
    { find: () => account, keep: vi.fn<() => void>(), drop: () => calls.push('account') },
    { forget: async (email) => void calls.push(`key ${email}`) },
    { dropUntrusted: async () => void calls.push('pin') },
    { drop: (userId) => calls.push(`offline ${userId}`) },
  )
  return { calls, forget }
}

describe('forgetting the remembered account', () => {
  it('takes what would still open it, and the account last', async () => {
    const { calls, forget } = setUp(ACCOUNT)

    await forget()

    // The PIN goes once its Secret Key is gone, and a try that stops halfway can be made again.
    expect(calls).toEqual(['key budi@uangku.id', 'pin', 'offline u1', 'account'])
  })

  it('does nothing without one', async () => {
    const { calls, forget } = setUp(null)

    await forget()

    expect(calls).toEqual([])
  })
})
