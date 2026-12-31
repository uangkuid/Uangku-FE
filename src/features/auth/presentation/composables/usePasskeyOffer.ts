import { computed } from 'vue'
import { onBeforeRouteLeave, useRoute } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { passkeyOfferUseCases } from '../../di'
import { safeRedirect } from '../guards/authGuard'
import { isSavingPasskey, usePasskeyCreation } from './usePasskeyCreation'

/** The one offer to add a passkey. Leaving it, whichever way, is an answer. */
export function usePasskeyOffer() {
  const route = useRoute()
  const session = useSessionStore()
  /** Where the user was going. */
  const next = computed(() => safeRedirect(route.query.redirect) ?? { name: 'home' })

  const creation = usePasskeyCreation(() => passkeyOfferUseCases.requestCode())
  const { stage, failure } = creation

  /** On to the code, which is only sent again once the last one is too old. */
  async function add() {
    if (creation.busy.value) return
    if (creation.stands() || (await creation.send()) === null) stage.value = 'code'
  }

  async function submitCode() {
    if (creation.canSubmit.value) await creation.checkCode()
  }

  function backToOffer() {
    if (creation.busy.value) return
    failure.value = ''
    stage.value = 'start'
  }

  onBeforeRouteLeave(() => {
    // The session ended meanwhile: the login takes over, and nothing was answered.
    if (session.status !== 'unlocked') return true
    if (isSavingPasskey()) return false
    passkeyOfferUseCases.finish()
    return true
  })

  return { ...creation, next, add, submitCode, backToOffer }
}
