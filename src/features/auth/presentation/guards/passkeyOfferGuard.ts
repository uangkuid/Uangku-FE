import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { passkeyOfferUseCases } from '../../di'
import { safeRedirect } from './authGuard'

/** The offer, on the way to `redirect` (home without one). */
export function passkeyOfferRoute(redirect: string | null = null): RouteLocationRaw {
  return { name: 'passkey-offer', query: redirect ? { redirect } : {} }
}

/** The offer opens only right after a sign-in with the password or a sign-up. */
export function passkeyOfferGuard(to: RouteLocationNormalized): true | RouteLocationRaw {
  if (to.name !== 'passkey-offer' || passkeyOfferUseCases.isDue()) return true
  return safeRedirect(to.query.redirect) ?? { name: 'home' }
}

/** Any other screen ends the wait for the offer, and with it what proves the password. */
export function dropPasskeyOffer(to: RouteLocationNormalized) {
  if (to.name !== 'passkey-offer' && to.name !== 'emergency-kit') passkeyOfferUseCases.drop()
}
