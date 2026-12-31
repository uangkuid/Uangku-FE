import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RouteLocationNormalized } from 'vue-router'
import { leavePasskeyOffer, passkeyOfferGuard, passkeyOfferRoute } from '../passkeyOfferGuard'

const offer = vi.hoisted(() => ({
  isDue: vi.fn<() => boolean>(() => false),
  drop: vi.fn<() => void>(),
  finish: vi.fn<() => void>(),
}))
vi.mock('@/features/auth/di', () => ({ passkeyOfferUseCases: offer }))

const to = (name: string, query = {}) => ({ name, query }) as RouteLocationNormalized

beforeEach(() => {
  vi.clearAllMocks()
  offer.isDue.mockReturnValue(false)
})

describe('passkeyOfferGuard', () => {
  it('opens the offer only while it is due', () => {
    expect(passkeyOfferGuard(to('passkey-offer'))).toEqual({ name: 'home' })
    expect(passkeyOfferGuard(to('passkey-offer', { redirect: '/wallets' }))).toBe('/wallets')
    expect(passkeyOfferGuard(to('passkey-offer', { redirect: '//evil.com' }))).toEqual({
      name: 'home',
    })
    expect(passkeyOfferGuard(to('wallets'))).toBe(true)

    offer.isDue.mockReturnValue(true)
    expect(passkeyOfferGuard(to('passkey-offer'))).toBe(true)
  })

  it('remembers where the user was going', () => {
    expect(passkeyOfferRoute()).toEqual({ name: 'passkey-offer', query: {} })
    expect(passkeyOfferRoute('/wallets')).toMatchObject({ query: { redirect: '/wallets' } })
  })

  it('does not wrap an offer that was reloaded in another one', () => {
    const reloaded = '/add-passkey?redirect=/wallets'
    expect(passkeyOfferRoute(reloaded)).toBe(reloaded)
    expect(passkeyOfferRoute('/add-passkey')).toBe('/add-passkey')
  })

  it('forgets the proof on any screen that does not lead to the offer', () => {
    leavePasskeyOffer(to('emergency-kit'), to('verify-email'))
    leavePasskeyOffer(to('passkey-offer'), to('login'))
    expect(offer.drop).not.toHaveBeenCalled()

    leavePasskeyOffer(to('home'), to('login'))
    expect(offer.drop).toHaveBeenCalledOnce()
    expect(offer.finish).not.toHaveBeenCalled()
  })

  it('takes going on from the offer as the answer', () => {
    leavePasskeyOffer(to('passkey-offer', { redirect: '/wallets' }), to('passkey-offer'))
    expect(offer.finish).not.toHaveBeenCalled()

    leavePasskeyOffer(to('home'), to('passkey-offer'))
    expect(offer.finish).toHaveBeenCalledOnce()
  })
})
