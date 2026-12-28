import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { registrationUseCases } from '../../di'
import { PASSWORD_MIN_LENGTH } from '../../domain/model/Password'
import { normalizeEmail } from '../../domain/secretKey'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { useRegistrationStore } from '../stores/registration'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** The first sign-up step: the account's details, checked against the server. */
export function useRegisterForm() {
  const router = useRouter()
  const registration = useRegistrationStore()

  const form = reactive({
    name: registration.name,
    email: registration.email || (registration.takenEmail ?? ''),
    password: '',
    confirmation: '',
  })
  const showPassword = ref(false)
  const showConfirmation = ref(false)
  const tried = ref(false)
  const busy = ref(false)
  const failure = ref('')

  // An answer that arrives after the user has left must not pull them back.
  let mounted = true
  onUnmounted(() => (mounted = false))

  const isEmailValid = computed(() => EMAIL_PATTERN.test(form.email.trim()))
  const isPasswordValid = computed(() => form.password.length >= PASSWORD_MIN_LENGTH)
  const matches = computed(() => !!form.confirmation && form.confirmation === form.password)

  const errors = computed(() => ({
    name: tried.value && !form.name.trim() ? 'Name is required' : '',
    email: emailError(),
    password:
      tried.value && !isPasswordValid.value
        ? form.password
          ? 'Password must be at least 8 characters'
          : 'Password is required'
        : '',
    confirmation: confirmationError(),
  }))

  function emailError() {
    if (registration.takenEmail === normalizeEmail(form.email)) {
      return authErrorMessage({ kind: 'emailTaken' })
    }
    if (!tried.value || isEmailValid.value) return ''
    return form.email.trim()
      ? 'Email is invalid. Use a format like name@email.com'
      : 'Email is required'
  }

  /** A mismatch shows once the confirmation is as long as the password, or on submitting. */
  function confirmationError() {
    if (!form.confirmation) return tried.value ? 'Please confirm your password' : ''
    const due = tried.value || form.confirmation.length >= form.password.length
    return due && !matches.value ? "Passwords don't match" : ''
  }

  watch(form, () => (failure.value = ''))

  async function submit() {
    tried.value = true
    const valid = form.name.trim() && isEmailValid.value && isPasswordValid.value && matches.value
    if (!valid || busy.value) return

    busy.value = true
    failure.value = ''
    const email = normalizeEmail(form.email)
    const details = { name: form.name.trim(), email, password: form.password }
    try {
      if (registration.reservedEmail !== email) {
        const sent = await registrationUseCases.reserveEmail(email)
        if (!mounted) return
        registration.reserve(email, sent)
      }
      registration.start(details)
      await router.push({ name: 'secret-key' })
    } catch (error) {
      const reason = reasonOf(error)
      if (reason.kind === 'emailTaken') registration.rejectEmail(email)
      else failure.value = authErrorMessage(reason)
    } finally {
      busy.value = false
    }
  }

  return { form, showPassword, showConfirmation, busy, failure, errors, matches, submit }
}
