import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases, pinUseCases } from '../../di'
import { AuthFailure, type AuthError } from '../../domain/model/AuthError'
import { PIN_LENGTH } from '../../domain/model/Pin'
import { isSecretKey, normalizeSecretKey } from '../../domain/secretKey'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { safeRedirect } from '../guards/authGuard'
import { usePinUnlockOfferStore } from '../stores/pinUnlockOffer'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/**
 * The login screen's state and actions, like a screen ViewModel. Two steps: the email, then the
 * password and Secret Key that unlock the data. When the session is `locked` (it survived a reload
 * but the keys did not), the form opens on the second step for the signed-in email, and asks for the
 * PIN instead on a device that may unlock with it.
 */
export function useLoginForm() {
  const router = useRouter()
  const route = useRoute()
  const session = useSessionStore()
  const pinOffer = usePinUnlockOfferStore()

  const isLocked = computed(() => session.status === 'locked')
  /** Unlocking without the server, which has not answered. */
  const isOffline = computed(() => isLocked.value && session.offline)
  const step = ref<'email' | 'unlock'>(isLocked.value ? 'unlock' : 'email')
  const email = ref(isLocked.value ? (session.user?.email ?? '') : '')
  const password = ref('')
  const secretKey = ref('')
  // Typing another key where one is saved replaces it, unless the user says otherwise.
  const remember = ref(isRemembered())
  const useAnotherKey = ref(false)
  /** The saved key may not unlock without the server, which is not there: it has to be typed. */
  const needsKey = ref(false)
  /** The answer to `asksOfflineUse`. */
  const offlineUse = ref(false)
  const showPassword = ref(false)
  const triedContinue = ref(false)
  const triedSignIn = ref(false)
  const busy = ref(false)
  const failure = ref('')
  const pin = ref('')
  const wrongPin = ref('')
  const prefersPassword = ref(false)
  /** Read again when a PIN is refused for good: what is stored is not reactive. */
  const canUsePin = ref(pinUseCases.canUnlock())
  const usesPin = computed(
    () => isLocked.value && !isOffline.value && canUsePin.value && !prefersPassword.value,
  )

  const isEmailValid = computed(() => EMAIL_PATTERN.test(email.value.trim()))
  const hasRememberedKey = computed(
    () => step.value === 'unlock' && authUseCases.hasRememberedSecretKey(email.value),
  )
  const usesRememberedKey = computed(
    () => hasRememberedKey.value && !useAnotherKey.value && !needsKey.value,
  )
  /** Asked once, of a key saved before it could unlock without a connection. */
  const asksOfflineUse = computed(
    () =>
      offlineModeEnabled() &&
      usesRememberedKey.value &&
      authUseCases.savedKeyOfflineUse(email.value) === null,
  )

  function isRemembered() {
    return email.value !== '' && authUseCases.hasRememberedSecretKey(email.value)
  }

  const emailError = computed(() => {
    if (!triedContinue.value || isEmailValid.value) return ''
    return email.value.trim()
      ? 'Email is invalid. Use a format like name@email.com'
      : 'Email is required'
  })
  const passwordError = computed(() =>
    triedSignIn.value && !password.value ? 'Password is required' : '',
  )
  const secretKeyError = computed(() => {
    if (!triedSignIn.value || usesRememberedKey.value) return ''
    if (!secretKey.value.trim()) return 'Secret key is required'
    return isSecretKey(normalizeSecretKey(secretKey.value))
      ? ''
      : 'Secret key is invalid. It starts with UANGKU- or ORATA-, then XXXXXX-XXXXXX-XXXXX-XXXXX-XXXXX'
  })
  /** The banner: why a sign-in failed, or why the last session ended. */
  const message = computed(() => failure.value || session.notice || '')

  // The key is uppercase only; show it that way as it is typed or pasted.
  watch(secretKey, (value) => {
    const upper = value.toUpperCase()
    if (upper !== value) secretKey.value = upper
  })
  watch([password, secretKey], () => {
    failure.value = ''
  })

  // Once the server answers the saved key will do again, unless one is already being typed.
  watch(
    isOffline,
    (offline) => {
      if (offline) {
        needsKey.value =
          hasRememberedKey.value && authUseCases.savedKeyOfflineUse(email.value) !== true
      } else if (!secretKey.value) needsKey.value = false
    },
    { immediate: true },
  )

  // The PIN needs the server, so a page opened without a connection asks for the password. Once the
  // server answers the PIN is there again, but never in place of what is already being typed.
  watch([isOffline, () => session.user], () => {
    const could = canUsePin.value
    canUsePin.value = pinUseCases.canUnlock()
    if (canUsePin.value && !could) {
      prefersPassword.value = busy.value || password.value !== '' || secretKey.value !== ''
    }
  })

  // Like a phone's lock screen, the last digit submits.
  watch(pin, (value) => {
    if (!value) return
    wrongPin.value = ''
    failure.value = ''
    if (value.length === PIN_LENGTH) void onUnlockWithPin()
  })

  function onContinue() {
    triedContinue.value = !isEmailValid.value
    if (!isEmailValid.value) return
    remember.value = isRemembered()
    step.value = 'unlock'
  }

  /** Return to step 1 and drop the credentials typed in step 2. */
  function backToEmail() {
    step.value = 'email'
    password.value = ''
    secretKey.value = ''
    remember.value = false
    useAnotherKey.value = false
    needsKey.value = false
    offlineUse.value = false
    showPassword.value = false
    triedSignIn.value = false
    failure.value = ''
  }

  /** In the locked state the email is the session's: changing it means signing out first. */
  async function changeAccount() {
    if (!isLocked.value) return backToEmail()
    busy.value = true
    try {
      await authUseCases.signOut()
      email.value = ''
      backToEmail()
    } catch (error) {
      failure.value = messageFor(error)
    } finally {
      busy.value = false
    }
  }

  /** Between the PIN and the password, which the user may prefer or have forgotten. */
  function togglePin() {
    prefersPassword.value = !prefersPassword.value
    pin.value = ''
    wrongPin.value = ''
    failure.value = ''
  }

  const goOn = () => router.replace(safeRedirect(route.query.redirect) ?? { name: 'home' })

  async function onUnlockWithPin() {
    if (busy.value || pin.value.length < PIN_LENGTH) return
    busy.value = true
    failure.value = ''
    try {
      await pinUseCases.unlock(pin.value)
      await goOn()
    } catch (error) {
      const reason = reasonOf(error)
      // A PIN that was not checked stays, to try again with the button.
      if (reason.kind === 'wrongPin') {
        pin.value = ''
        wrongPin.value = authErrorMessage(reason)
      } else {
        failure.value = authErrorMessage(reason)
        canUsePin.value = pinUseCases.canUnlock()
        if (!canUsePin.value) pin.value = ''
      }
    } finally {
      busy.value = false
    }
  }

  async function onSignIn() {
    triedSignIn.value = true
    if (passwordError.value || secretKeyError.value || busy.value) return

    busy.value = true
    failure.value = ''
    try {
      await authUseCases.signIn({
        email: email.value,
        password: password.value,
        secretKey: usesRememberedKey.value ? null : secretKey.value,
        // A key typed only for want of a connection says nothing about the saved one.
        remember: needsKey.value ? null : remember.value,
        offlineUse: asksOfflineUse.value ? offlineUse.value : null,
      })
      await goOn()
      if (pinUseCases.shouldOfferUnlock()) pinOffer.open()
    } catch (error) {
      failure.value = messageFor(error)
      // The saved key is gone (and forgotten): ask for it, keeping the message on screen.
      if (error instanceof AuthFailure && error.error.kind === 'savedSecretKeyLost') {
        useAnotherKey.value = true
        triedSignIn.value = false
      }
      if (error instanceof AuthFailure && error.error.kind === 'secretKeyNeeded') {
        needsKey.value = true
        triedSignIn.value = false
      }
    } finally {
      busy.value = false
    }
  }

  function messageFor(error: unknown) {
    const reason: AuthError = error instanceof AuthFailure ? error.error : { kind: 'unexpected' }
    return authErrorMessage(reason, usesRememberedKey.value)
  }

  return {
    step,
    email,
    password,
    secretKey,
    remember,
    useAnotherKey,
    needsKey,
    asksOfflineUse,
    offlineUse,
    showPassword,
    busy,
    pin,
    wrongPin,
    usesPin,
    canUsePin: computed(() => isLocked.value && !isOffline.value && canUsePin.value),
    togglePin,
    onUnlockWithPin,
    isLocked,
    isOffline,
    offlineMode: offlineModeEnabled(),
    usesRememberedKey,
    emailError,
    passwordError,
    secretKeyError,
    message,
    hasFailure: computed(() => failure.value !== ''),
    onContinue,
    backToEmail,
    changeAccount,
    onSignIn,
  }
}
