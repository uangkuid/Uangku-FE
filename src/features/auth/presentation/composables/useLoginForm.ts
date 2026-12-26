import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '../../di'
import { AuthFailure, type AuthError } from '../../domain/model/AuthError'
import { isSecretKey, normalizeSecretKey } from '../../domain/secretKey'
import { authErrorMessage } from '../authErrorCopy'
import { safeRedirect } from '../guards/authGuard'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/**
 * The login screen's state and actions, like a screen ViewModel. Two steps: the email, then the
 * password and Secret Key that unlock the data. When the session is `locked` (it survived a reload
 * but the keys did not), the form opens on the second step for the signed-in email.
 */
export function useLoginForm() {
  const router = useRouter()
  const route = useRoute()
  const session = useSessionStore()

  const isLocked = computed(() => session.status === 'locked')
  /** Unlocking without the server, which has not answered. */
  const isOffline = computed(() => isLocked.value && session.offline)
  const step = ref<'email' | 'unlock'>(isLocked.value ? 'unlock' : 'email')
  const email = ref(isLocked.value ? (session.user?.email ?? '') : '')
  const password = ref('')
  const secretKey = ref('')
  const remember = ref(isTrusted())
  const useAnotherKey = ref(false)
  const showPassword = ref(false)
  const triedContinue = ref(false)
  const triedSignIn = ref(false)
  const busy = ref(false)
  const failure = ref('')

  const isEmailValid = computed(() => EMAIL_PATTERN.test(email.value.trim()))
  const hasRememberedKey = computed(
    () => step.value === 'unlock' && authUseCases.hasRememberedSecretKey(email.value),
  )
  const usesRememberedKey = computed(() => hasRememberedKey.value && !useAnotherKey.value)
  /**
   * The box that trusts this device. With a saved key it only shows while offline mode has not been
   * agreed to here, as for a key saved before there was one.
   */
  const asksTrust = computed(
    () => !usesRememberedKey.value || (offlineModeEnabled() && !isTrusted()),
  )

  function isTrusted() {
    return email.value !== '' && authUseCases.isTrustedDevice(email.value)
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

  function onContinue() {
    triedContinue.value = !isEmailValid.value
    if (!isEmailValid.value) return
    remember.value = isTrusted()
    step.value = 'unlock'
  }

  /** Return to step 1 and drop the credentials typed in step 2. */
  function backToEmail() {
    step.value = 'email'
    password.value = ''
    secretKey.value = ''
    remember.value = false
    useAnotherKey.value = false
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
        remember: remember.value,
      })
      await router.replace(safeRedirect(route.query.redirect) ?? { name: 'home' })
    } catch (error) {
      failure.value = messageFor(error)
      // The saved key is gone (and forgotten): ask for it, keeping the message on screen.
      if (error instanceof AuthFailure && error.error.kind === 'savedSecretKeyLost') {
        useAnotherKey.value = true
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
    showPassword,
    busy,
    isLocked,
    isOffline,
    asksTrust,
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
