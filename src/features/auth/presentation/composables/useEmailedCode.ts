import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import type { AuthError } from '@/features/auth/domain/model/AuthError'
import { PIN_CODE_TTL_SECONDS, type PinCode } from '@/features/auth/domain/model/Pin'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

/**
 * The emailed code that confirms a change to the account, which `request` has sent. `submitting` says
 * that the code is being used, so no other one may be asked for.
 */
export function useEmailedCode(
  submitting: Readonly<Ref<boolean>>,
  request: () => Promise<PinCode>,
) {
  const code = ref('')
  const sent = shallowRef<(PinCode & { at: number }) | null>(null)
  const sending = ref(false)
  const resent = ref(false)
  const wrongCode = ref(false)
  const failure = ref('')

  const busy = computed(() => sending.value || submitting.value)

  watch(code, (value) => {
    wrongCode.value = false
    failure.value = ''
    if (value) resent.value = false
  })

  /** Whether the code sent before can still be typed, so no other one is needed. */
  const stands = () =>
    sent.value !== null && Date.now() - sent.value.at < PIN_CODE_TTL_SECONDS * 1000

  async function send(): Promise<boolean> {
    if (busy.value) return false
    sending.value = true
    failure.value = ''
    resent.value = false
    try {
      const sentCode = await request()
      sent.value = { ...sentCode, at: Date.now() }
      code.value = ''
      wrongCode.value = false
      return true
    } catch (error) {
      failure.value = authErrorMessage(reasonOf(error))
      return false
    } finally {
      sending.value = false
    }
  }

  async function resend() {
    if (await send()) resent.value = true
  }

  /** Says why the request that used the code failed. */
  function refuse(reason: AuthError) {
    if (reason.kind === 'wrongCode') {
      wrongCode.value = true
      return
    }
    // A code that can't be used anymore leaves only Resend.
    if (reason.kind === 'codeExpired') sent.value = null
    failure.value = authErrorMessage(reason)
  }

  return { code, sent, sending, resent, wrongCode, failure, busy, stands, send, resend, refuse }
}
