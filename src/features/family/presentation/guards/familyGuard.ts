import type { RouteLocationNormalized, RouteLocationRaw, RouteRecordName } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { familySecrets } from '../familySecrets'
import { scannedInvite } from '../scannedInvite'

/** The screens that start a family: only for a user who has none. */
const WITHOUT_FAMILY = new Set<RouteRecordName | null | undefined>([
  'family-start',
  'family-create',
  'family-join',
  'family-invitation',
])

/**
 * Sends the user to the Family screen that fits: with no family, `/family` is the start screen;
 * with one, the screens that make or join a family lead back to it. A Family Kit opens only while its
 * Family Secret Key waits to be saved (after a reload it is gone, and so is the way back to it), and
 * an invitation only after it was scanned. Runs after `authGuard`, which has restored the session, so
 * `user.family` is known.
 */
export function familyGuard(to: RouteLocationNormalized): true | RouteLocationRaw {
  const family = useSessionStore().user?.family ?? null
  if (to.name === 'family' && !family) return { name: 'family-start' }
  if (WITHOUT_FAMILY.has(to.name) && family) return { name: 'family' }
  if ((to.name === 'family-kit' || to.name === 'family-join-kit') && !familySecrets.secretKey) {
    return { name: 'family' }
  }
  if (to.name === 'family-invitation' && !scannedInvite.preview) return { name: 'family-join' }
  return true
}
