import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'

/**
 * - `unknown`: the app has not asked the server yet (first navigation after a load).
 * - `signedOut`: no session; show the login screen.
 * - `locked`: the server session is alive (refresh worked) but the keys are not in memory, as after
 *   a reload: the user must enter their password again to read their data. Or the server did not
 *   answer and this device may unlock without it (`offline`).
 * - `unlocked`: signed in with the keys in memory.
 */
export type SessionStatus = 'unknown' | 'signedOut' | 'locked' | 'unlocked'

/**
 * The session shared by the whole app, like an Android `SessionManager` singleton. Nothing here is
 * persisted: the access token stays in memory, and the refresh token is an HttpOnly cookie that
 * JavaScript cannot read. The keys themselves live in `keyring`.
 */
export const useSessionStore = defineStore('session', () => {
  const status = ref<SessionStatus>('unknown')
  const accessToken = ref<string | null>(null)
  const user = shallowRef<User | null>(null)
  /** Why the session ended, shown on the login screen. */
  const notice = ref<string | null>(null)
  /** What the user did that ended the session, e.g. changing the password, confirmed there once. */
  const confirmation = ref<string | null>(null)

  /** The server ended the session (expired, revoked, blocked), rather than the user or this tab. */
  const refused = ref(false)
  /** There is a user but no access token: the server has not confirmed the session since the load. */
  const offline = computed(() => user.value !== null && accessToken.value === null)

  function setAccessToken(token: string) {
    accessToken.value = token
  }

  function lock(profile: User) {
    user.value = profile
    refused.value = false
    status.value = 'locked'
  }

  function unlock(profile: User) {
    user.value = profile
    notice.value = null
    confirmation.value = null
    refused.value = false
    status.value = 'unlocked'
  }

  /** Shows a new profile photo; ignored when the session belongs to another user by now. */
  function setAvatar(userId: string, avatar: string) {
    if (user.value?.id !== userId) return
    user.value = { ...user.value, avatar }
  }

  /** Shows a new name; ignored when the session belongs to another user by now. */
  function setName(userId: string, name: string) {
    if (user.value?.id !== userId) return
    user.value = { ...user.value, name }
  }

  /** Shows whether the PIN is on; ignored when the session belongs to another user by now. */
  function setPinEnabled(userId: string, isPinEnabled: boolean) {
    if (user.value?.id !== userId) return
    user.value = { ...user.value, isPinEnabled }
  }

  /**
   * Records that the user made, joined or left a family, so every screen sees it without another
   * `GET /user`. Ignored when the session belongs to another user by now.
   */
  function setFamily(userId: string, family: User['family']) {
    if (user.value?.id !== userId) return
    user.value = { ...user.value, family }
  }

  /** Ends the session in this tab: drops the token, the profile and the keys. */
  function clear(reason: string | null = null, byServer = false) {
    keyring.clear()
    accessToken.value = null
    user.value = null
    notice.value = reason
    confirmation.value = null
    refused.value = byServer
    status.value = 'signedOut'
  }

  /**
   * Says why on the login screen when the session ended before the reason was known. Ignored while
   * there is a session, whose screen says it itself.
   */
  function explain(reason: string) {
    if (status.value === 'signedOut') notice.value = reason
  }

  /** Says on the login screen that what ended the session worked. */
  function confirm(message: string) {
    confirmation.value = message
  }

  function dismissConfirmation() {
    confirmation.value = null
  }

  /** Forgets everything and asks the server again on the next navigation. */
  function reset() {
    clear()
    status.value = 'unknown'
  }

  return {
    status,
    accessToken,
    user,
    notice,
    confirmation,
    refused,
    offline,
    setAccessToken,
    lock,
    unlock,
    setAvatar,
    setName,
    setPinEnabled,
    setFamily,
    clear,
    explain,
    confirm,
    dismissConfirmation,
    reset,
  }
})
