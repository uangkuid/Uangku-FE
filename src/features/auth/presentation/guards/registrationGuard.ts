import type { RouteLocationNormalized, RouteLocationRaw, RouteRecordName } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { useRegistrationStore, type RegistrationStage } from '../stores/registration'

/** The sign-up screens in order, by route name, with how far the sign-up must be to open each. */
const STEPS = new Map<RouteRecordName | null | undefined, RegistrationStage>([
  ['register', 'form'],
  ['secret-key', 'key'],
  ['verify-email', 'verify'],
  ['emergency-kit', 'kit'],
])
const ORDER: RegistrationStage[] = ['form', 'key', 'verify', 'kit']

function stepOf(route: RouteLocationNormalized) {
  return STEPS.get(route.name)
}

/**
 * Keeps the sign-up steps in order. A step opened too early, e.g. after a reload, goes back to the
 * first one; once the account exists only the Emergency Kit is left. Runs after `authGuard`.
 */
export function registrationGuard(to: RouteLocationNormalized): true | RouteLocationRaw {
  const step = stepOf(to)
  if (!step) return true

  const { stage } = useRegistrationStore()
  if (stage === 'kit') return step === 'kit' ? true : { name: 'emergency-kit' }
  // The kit can't be shown without the key; a signed-out visitor continues to login from home.
  if (step === 'kit') return { name: 'home' }
  if (stage === 'form' && useSessionStore().status === 'unlocked') return { name: 'home' }
  return ORDER.indexOf(step) <= ORDER.indexOf(stage) ? true : { name: 'register' }
}

/** Leaving the sign-up before the account exists drops what was entered, and the keys. */
export function dropAbandonedRegistration(to: RouteLocationNormalized) {
  if (stepOf(to)) return
  const registration = useRegistrationStore()
  if (registration.hasDraft && registration.stage !== 'kit') registration.reset()
}
