import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { registrationUseCases } from '../../di'
import {
  CODE_LENGTH,
  CODE_TTL_SECONDS,
  RESEND_COOLDOWN_SECONDS,
} from '../../domain/usecase/registration'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { useRegistrationStore } from '../stores/registration'
import { useUnloadWarning } from './useUnloadWarning'

/**
 * The email step: a code is sent on arrival, and submitting it creates the account, since the server
 * only checks a code as part of creating one.
 */
export function useEmailVerification() {
  const router = useRouter()
  const registration = useRegistrationStore()

  const code = ref('')
  const tried = ref(false)
  const wrong = ref(false)
  const sending = ref(false)
  const resent = ref(false)
  const creating = ref(false)
  const failure = ref('')
  const now = ref(Date.now())

  /** Seconds until another code can be asked for. */
  const resendIn = computed(() => {
    const sentAt = registration.ticket?.sentAt
    if (sentAt === undefined) return 0
    return Math.max(0, Math.ceil((sentAt + RESEND_COOLDOWN_SECONDS * 1000 - now.value) / 1000))
  })

  const codeError = computed(() => {
    if (wrong.value) return authErrorMessage({ kind: 'wrongCode' })
    if (!tried.value || code.value.length === CODE_LENGTH) return ''
    return code.value ? 'Enter all 6 digits of the code' : 'Enter the 6-digit code from your email'
  })

  watch(code, () => {
    wrong.value = false
    failure.value = ''
  })

  let timer: ReturnType<typeof setInterval>
  onMounted(() => {
    timer = setInterval(() => (now.value = Date.now()), 1000)
    const sentAt = registration.ticket?.sentAt
    if (sentAt === undefined || Date.now() - sentAt >= CODE_TTL_SECONDS * 1000) void send()
  })
  onUnmounted(() => clearInterval(timer))

  // Leaving halfway would drop the keys of an account that may be being made.
  onBeforeRouteLeave(() => !creating.value || registration.stage === 'kit')
  useUnloadWarning(() => creating.value)

  async function send() {
    if (sending.value || creating.value) return
    sending.value = true
    failure.value = ''
    resent.value = false
    // Only a code the user asked for is announced as new.
    const again = registration.ticket !== null
    try {
      const ticket = await registrationUseCases.sendCode(registration.email)
      code.value = ''
      tried.value = false
      now.value = Date.now()
      registration.codeSent(ticket)
      resent.value = again
    } catch (error) {
      await explain(error)
    } finally {
      sending.value = false
    }
  }

  async function submit() {
    tried.value = true
    if (code.value.length !== CODE_LENGTH || sending.value || creating.value) return
    const { name, email, ticket } = registration
    if (!ticket) {
      failure.value = authErrorMessage({ kind: 'codeExpired' })
      return
    }

    creating.value = true
    failure.value = ''
    try {
      await registrationUseCases.createAccount({ name, email, code: code.value, uuid: ticket.uuid })
      registration.created()
      await router.replace({ name: 'emergency-kit' })
    } catch (error) {
      // Free to leave again: a taken address goes back to the first step.
      creating.value = false
      await explain(error)
    } finally {
      creating.value = false
    }
  }

  async function explain(error: unknown) {
    const reason = reasonOf(error)
    if (reason.kind === 'wrongCode') {
      wrong.value = true
    } else if (reason.kind === 'emailTaken') {
      registration.rejectEmail(registration.email)
      await router.replace({ name: 'register' })
    } else {
      // A used-up code frees the resend button at once.
      if (reason.kind === 'codeExpired') registration.codeSent(null)
      failure.value = authErrorMessage(reason)
    }
  }

  return {
    code,
    codeError,
    failure,
    sending,
    resent,
    resendIn,
    creating,
    send,
    submit,
  }
}
