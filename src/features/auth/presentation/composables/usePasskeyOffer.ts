import { computed } from 'vue'
import { onBeforeRouteLeave, useRoute } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { passkeyOfferUseCases } from '../../di'
import { safeRedirect } from '../guards/authGuard'
import { isSavingPasskey, usePasskeyCreation } from './usePasskeyCreation'

/** The one offer to add a passkey. Going on to another screen is an answer (`leavePasskeyOffer`). */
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

  // Once the session has ended the login takes over, whatever was going on.
  onBeforeRouteLeave(() => session.status !== 'unlocked' || !isSavingPasskey())

  return { ...creation, next, add, submitCode, backToOffer }
}
