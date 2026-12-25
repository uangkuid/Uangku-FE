import { ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'

/**
 * - `unknown`: the app has not asked the server yet (first navigation after a load).
 * - `signedOut`: no session; show the login screen.
 * - `locked`: the server session is alive (refresh worked) but the keys are not in memory, as after
 *   a reload: the user must enter their password again to read their data.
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

  function setAccessToken(token: string) {
    accessToken.value = token
  }

  function lock(profile: User) {
    user.value = profile
    status.value = 'locked'
  }

  function unlock(profile: User) {
    user.value = profile
    notice.value = null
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

  /**
   * Records that the user made, joined or left a family, so every screen sees it without another
   * `GET /user`. Ignored when the session belongs to another user by now.
   */
  function setFamily(userId: string, family: User['family']) {
    if (user.value?.id !== userId) return
    user.value = { ...user.value, family }
  }

  /** Ends the session in this tab: drops the token, the profile and the keys. */
  function clear(reason: string | null = null) {
    keyring.clear()
    accessToken.value = null
    user.value = null
    notice.value = reason
    status.value = 'signedOut'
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
    setAccessToken,
    lock,
    unlock,
    setAvatar,
    setName,
    setFamily,
    clear,
    reset,
  }
})
