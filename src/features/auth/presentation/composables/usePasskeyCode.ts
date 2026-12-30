import { computed, ref, watch, type Ref } from 'vue'
import type { AuthError } from '../../domain/model/AuthError'
import { PIN_LENGTH, type PinCode } from '../../domain/model/Pin'
import { reasonOf } from '../authErrorCopy'
import { CODE_NOT_SENT, managePasskeyMessage } from '../passkeyCopy'
import { useEmailedCode } from './useEmailedCode'

const CODE_ERRORS: Partial<Record<AuthError['kind'], string>> = {
  wrongCode: "That code isn't right. Check your email and try again.",
  codeExpired: 'That code has expired. Send a new one.',
  codeBurned: 'Too many wrong codes. Send a new one to continue.',
}

/** The emailed code for adding or removing a passkey, whose errors show at the code itself. */
export function usePasskeyCode(
  submitting: Readonly<Ref<boolean>>,
  request: () => Promise<PinCode>,
) {
  /** Why the last request for a code failed. */
  let refusal: AuthError | null = null
  const emailed = useEmailedCode(submitting, async () => {
    refusal = null
    try {
      return await request()
    } catch (error) {
      refusal = reasonOf(error)
      throw error
    }
  })
  const { code, sent, failure } = emailed
  const codeError = ref('')
  const canSubmit = computed(
    () => !emailed.busy.value && sent.value !== null && code.value.length === PIN_LENGTH,
  )

  // A code that can't be used anymore leaves only Resend, whatever is typed.
  watch(code, () => {
    if (sent.value) codeError.value = ''
  })

  /** Resolves with why no code was sent, or null once one was. */
  async function send(): Promise<AuthError | null> {
    if (await emailed.send()) {
      codeError.value = ''
      return null
    }
    if (refusal) {
      failure.value = refusal.kind === 'unreachable' ? CODE_NOT_SENT : managePasskeyMessage(refusal)
    }
    return refusal
  }

  async function resend() {
    emailed.resent.value = (await send()) === null
  }

  /** Shows the reason if it is about the code; says whether it was. */
  function refuse(reason: AuthError): boolean {
    const message = CODE_ERRORS[reason.kind]
    if (!message) return false
    if (reason.kind !== 'wrongCode') sent.value = null
    codeError.value = message
    return true
  }

  return { ...emailed, codeError, canSubmit, send, resend, refuse }
}
