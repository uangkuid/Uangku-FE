import type { RouteLocationNormalized, RouteLocationRaw, RouteRecordName } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'

/** The screens that start a family: only for a user who has none. */
const WITHOUT_FAMILY = new Set<RouteRecordName | null | undefined>([
  'family-start',
  'family-create',
  'family-join',
  'family-invitation',
])

/**
 * Sends the user to the Family screen that fits: with no family, `/family` is the start screen;
 * with one, the screens that make or join a family lead back to it. The Family Kit screens are not
 * guarded here: they belong to the flow that just made or joined the family. Runs after `authGuard`,
 * which has restored the session, so `user.family` is known.
 */
export function familyGuard(to: RouteLocationNormalized): true | RouteLocationRaw {
  const family = useSessionStore().user?.family ?? null
  if (to.name === 'family' && !family) return { name: 'family-start' }
  if (WITHOUT_FAMILY.has(to.name) && family) return { name: 'family' }
  return true
}
