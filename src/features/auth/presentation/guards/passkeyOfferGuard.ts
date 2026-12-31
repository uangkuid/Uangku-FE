import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { passkeyOfferUseCases } from '../../di'
import { safeRedirect } from './authGuard'

/** The offer, on the way to `redirect` (home without one). */
export function passkeyOfferRoute(redirect: string | null = null): RouteLocationRaw {
  // The offer was reloaded, so the login leads back to it: it already says where to go next.
  if (redirect?.split(/[?#]/)[0] === '/add-passkey') return redirect
  return { name: 'passkey-offer', query: redirect ? { redirect } : {} }
}

/** The offer opens only right after a sign-in with the password or a sign-up. */
export function passkeyOfferGuard(to: RouteLocationNormalized): true | RouteLocationRaw {
  if (to.name !== 'passkey-offer' || passkeyOfferUseCases.isDue()) return true
  return safeRedirect(to.query.redirect) ?? { name: 'home' }
}

/**
 * Once another screen has opened: coming from the offer that is an answer, and any other one ends the
 * wait for it. Either way what proves the password is forgotten.
 */
export function leavePasskeyOffer(to: RouteLocationNormalized, from: RouteLocationNormalized) {
  if (to.name === 'passkey-offer') return
  if (from.name === 'passkey-offer') passkeyOfferUseCases.finish()
  else if (to.name !== 'emergency-kit') passkeyOfferUseCases.drop()
}
