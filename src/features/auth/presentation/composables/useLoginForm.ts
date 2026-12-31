import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases, passkeyOfferUseCases, passkeyUseCases, pinUseCases } from '../../di'
import { AuthFailure, type AuthError } from '../../domain/model/AuthError'
import { PIN_LENGTH } from '../../domain/model/Pin'
import { isSecretKey, normalizeEmail, normalizeSecretKey } from '../../domain/secretKey'
import { authErrorMessage, passkeyErrorMessage, reasonOf } from '../authErrorCopy'
import { safeRedirect } from '../guards/authGuard'
import { passkeyOfferRoute } from '../guards/passkeyOfferGuard'
import { maskEmail } from '../maskEmail'
import { usePinUnlockOfferStore } from '../stores/pinUnlockOffer'
import { usePasskeyPrompt } from './usePasskeyPrompt'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/**
 * The login screen's state and actions, like a screen ViewModel. Two steps: the email, then the
 * password and Secret Key that unlock the data. When the session is `locked` (it survived a reload
 * but the keys did not), the form opens on the second step for the signed-in email, and asks for the
 * PIN instead on a device that may unlock with it. A passkey does both steps at once, and is asked for
 * first to unlock where one was used before. Signed out on a device that remembers the last account,
 * it opens on the second step for that one.
 */
export function useLoginForm() {
  const router = useRouter()
  const route = useRoute()
  const session = useSessionStore()
  const pinOffer = usePinUnlockOfferStore()

  const isLocked = computed(() => session.status === 'locked')
  /** Unlocking without the server, which has not answered. */
  const isOffline = computed(() => isLocked.value && session.offline)
  /** Who signed in here last, offered again while signed out. */
  const remembered = shallowRef(authUseCases.rememberedAccount())
  const wantsRemembered = ref(!isLocked.value && remembered.value !== null)
  const step = ref<'email' | 'unlock'>(isLocked.value || wantsRemembered.value ? 'unlock' : 'email')
  const email = ref(isLocked.value ? (session.user?.email ?? '') : (remembered.value?.email ?? ''))
  /** Signing in as the remembered account, whose email is not typed. */
  const usesRememberedAccount = computed(
    () => !isLocked.value && step.value === 'unlock' && wantsRemembered.value,
  )
  /** The account the screen offers to remove, if any. */
  const removableId = computed(() =>
    usesRememberedAccount.value ? (remembered.value?.userId ?? null) : null,
  )
  /** Who the second step is for, unless the email was just typed. */
  const account = computed(() => {
    if (step.value !== 'unlock') return null
    if (isLocked.value) {
      const user = session.user
      return user && { name: user.name, email: user.email }
    }
    const last = wantsRemembered.value ? remembered.value : null
    return last && { name: last.name, email: maskEmail(last.email) }
  })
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
  /** Read again when a passkey turns out not to work here, like `canUsePin`. */
  const canUsePasskey = ref(passkeyUseCases.canUnlock())
  /** The user would rather not use the passkey for now. */
  const prefersTyping = ref(false)
  const usesPasskey = computed(
    () => isLocked.value && !isOffline.value && canUsePasskey.value && !prefersTyping.value,
  )
  const usesPin = computed(
    () =>
      isLocked.value &&
      !isOffline.value &&
      canUsePin.value &&
      !prefersPassword.value &&
      !usesPasskey.value,
  )

  const isPasskeySupported = passkeyUseCases.isSupported()
  const passkey = usePasskeyPrompt(() => {
    if (step.value === 'email' || usesRememberedAccount.value) {
      return isPasskeySupported ? 'signIn' : null
    }
    return usesPasskey.value ? 'unlock' : null
  })
  /** Why signing in with a passkey failed, shown at its button. */
  const passkeyFailure = ref('')
  /** The passkey was right, but the data takes the password and Secret Key. */
  const passkeyVerified = ref(false)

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
      prefersPassword.value = isTyping()
    }
    const couldPasskey = canUsePasskey.value
    canUsePasskey.value = passkeyUseCases.canUnlock()
    if (canUsePasskey.value && !couldPasskey) prefersTyping.value = isTyping() || pin.value !== ''
  })

  function isTyping() {
    return busy.value || password.value !== '' || secretKey.value !== ''
  }

  // The button works again, so what it said no longer holds.
  watch(passkey.isCoolingDown, (resting) => {
    if (resting) return
    passkeyFailure.value = ''
    if (usesPasskey.value) failure.value = ''
  })

  // Like a phone's lock screen, the last digit submits.
  watch(pin, (value) => {
    if (!value) return
    wrongPin.value = ''
    failure.value = ''
    if (value.length === PIN_LENGTH) void onUnlockWithPin()
  })

  function onContinue() {
    if (passkey.stage.value === 'opening') return
    triedContinue.value = !isEmailValid.value
    if (!isEmailValid.value) return
    passkey.cancel()
    passkeyFailure.value = ''
    askForPassword()
  }

  function askForPassword() {
    remember.value = isRemembered()
    step.value = 'unlock'
  }

  /** Return to step 1 and drop the credentials typed in step 2. */
  function backToEmail() {
    step.value = 'email'
    wantsRemembered.value = false
    clearCredentials()
  }

  function clearCredentials() {
    password.value = ''
    secretKey.value = ''
    remember.value = false
    useAnotherKey.value = false
    needsKey.value = false
    offlineUse.value = false
    passkeyVerified.value = false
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
      if (!isLocked.value) showSignedOut()
    } catch (error) {
      failure.value = messageFor(error)
    } finally {
      busy.value = false
    }
  }

  /** Away from the remembered account, which stays for next time. */
  function useAnotherAccount() {
    if (busy.value || passkey.stage.value === 'opening') return
    passkey.cancel()
    passkeyFailure.value = ''
    triedContinue.value = false
    email.value = ''
    backToEmail()
  }

  /** The first screen of someone signed out: the remembered account's, or the email step. */
  function showSignedOut() {
    remembered.value = authUseCases.rememberedAccount()
    passkey.cancel()
    passkeyFailure.value = ''
    triedContinue.value = false
    pin.value = ''
    wrongPin.value = ''
    clearCredentials()
    if (remembered.value) {
      wantsRemembered.value = true
      email.value = remembered.value.email
      askForPassword()
    } else {
      email.value = ''
      backToEmail()
    }
  }

  async function removeAccount(userId: string) {
    // A passkey in use cannot be stopped, and would sign in to what is being removed.
    if (busy.value || passkey.stage.value === 'opening') return
    passkey.cancel()
    passkeyFailure.value = ''
    busy.value = true
    try {
      await authUseCases.forgetAccount(userId)
    } catch (error) {
      failure.value = messageFor(error)
      return
    } finally {
      busy.value = false
    }
    // Another tab may have signed in meanwhile.
    if (!isLocked.value) showSignedOut()
  }

  // Other tabs move the session while this screen is open. After a sign-in there the form is that
  // account's lock screen; a sign-out under a lock screen leaves the screen of someone signed out.
  let isLockScreen = isLocked.value
  watch(
    () => session.status,
    (status) => {
      if (status === 'locked' && session.user) {
        isLockScreen = true
        wantsRemembered.value = false
        clearCredentials()
        email.value = session.user.email
        askForPassword()
      } else if (status === 'signedOut' && isLockScreen) {
        isLockScreen = false
        showSignedOut()
      } else if (status === 'unlocked') {
        isLockScreen = false
      }
    },
  )

  /** Between the PIN and the password, which the user may prefer or have forgotten. */
  function togglePin() {
    prefersPassword.value = !prefersPassword.value
    pin.value = ''
    wrongPin.value = ''
    failure.value = ''
  }

  const goOn = () => router.replace(safeRedirect(route.query.redirect) ?? { name: 'home' })

  /** Away from the passkey: to the PIN where there is one, else the password. */
  function togglePasskey() {
    if (passkey.stage.value === 'opening') return
    passkey.cancel()
    prefersTyping.value = !prefersTyping.value
    prefersPassword.value = false
    pin.value = ''
    wrongPin.value = ''
    failure.value = ''
  }

  async function onSignInWithPasskey() {
    passkeyFailure.value = ''
    const result = await passkey.run(passkeyUseCases.signIn, (reason) => {
      passkeyFailure.value = passkeyErrorMessage(reason, 'signIn')
    })
    if (result?.kind === 'signedIn') await goOn()
    if (result?.kind === 'passwordNeeded') {
      // The passkey may be another account's than the one on the card.
      if (normalizeEmail(result.email) !== normalizeEmail(email.value)) {
        wantsRemembered.value = false
        clearCredentials()
      }
      email.value = result.email
      passkeyVerified.value = true
      askForPassword()
    }
  }

  async function onUnlockWithPasskey() {
    failure.value = ''
    const user = await passkey.run(passkeyUseCases.unlock, (reason) => {
      failure.value = passkeyErrorMessage(reason, 'unlock')
      canUsePasskey.value = passkeyUseCases.canUnlock()
    })
    if (user) await goOn()
  }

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
    // The remembered account's screen offers a passkey beside the password.
    if (passkey.stage.value === 'opening') return
    passkey.cancel()
    passkeyFailure.value = ''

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
      // One offer at a time: the PIN's waits for the next sign-in.
      if (passkeyOfferUseCases.isDue()) {
        await router.replace(passkeyOfferRoute(safeRedirect(route.query.redirect)))
      } else {
        await goOn()
        if (pinUseCases.shouldOfferUnlock()) pinOffer.open()
      }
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
    account,
    usesRememberedAccount,
    removableId,
    useAnotherAccount,
    removeAccount,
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
    isPasskeySupported,
    passkeyStage: passkey.stage,
    isPasskeyResting: passkey.isCoolingDown,
    passkeyFailure,
    passkeyVerified,
    usesPasskey,
    canUsePasskey: computed(() => isLocked.value && !isOffline.value && canUsePasskey.value),
    togglePasskey,
    onSignInWithPasskey,
    onUnlockWithPasskey,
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
