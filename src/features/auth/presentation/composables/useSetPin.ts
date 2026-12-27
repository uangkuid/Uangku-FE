import { computed, ref, shallowRef, watch } from 'vue'
import { pinUseCases } from '@/features/auth/di'
import {
  PIN_CODE_TTL_SECONDS,
  PIN_LENGTH,
  type PinCode,
  type PinEnableResult,
} from '@/features/auth/domain/model/Pin'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'

/**
 * The PIN is being turned on, so its sheet stays: the code works once, and the answer is the only
 * word of whether it worked.
 */
const turningOn = shallowRef(false)
export const isTurningOnPin = () => turningOn.value

/** The three steps of Set PIN, like the sheet's ViewModel: the PIN, its confirmation, the code. */
export function useSetPin(done: (result: PinEnableResult) => void) {
  const step = ref<1 | 2 | 3>(1)
  const pin = ref('')
  const confirmation = ref('')
  const code = ref('')
  const sent = shallowRef<(PinCode & { at: number }) | null>(null)
  const sending = ref(false)
  const resent = ref(false)
  const wrongCode = ref(false)
  const failure = ref('')

  const busy = computed(() => sending.value || turningOn.value)
  const mismatch = computed(
    () => confirmation.value.length === PIN_LENGTH && confirmation.value !== pin.value,
  )
  const canContinue = computed(() => {
    if (busy.value) return false
    if (step.value === 1) return pin.value.length === PIN_LENGTH
    if (step.value === 2) return confirmation.value === pin.value
    return sent.value !== null && code.value.length === PIN_LENGTH
  })

  watch(code, (value) => {
    wrongCode.value = false
    failure.value = ''
    if (value) resent.value = false
  })

  /** Whether the code sent before can still be typed, so no other one is needed. */
  const codeStands = () =>
    sent.value !== null && Date.now() - sent.value.at < PIN_CODE_TTL_SECONDS * 1000

  async function send(): Promise<boolean> {
    if (busy.value) return false
    sending.value = true
    failure.value = ''
    resent.value = false
    try {
      const sentCode = await pinUseCases.requestCode()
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

  async function turnOn() {
    const target = sent.value
    if (!target) return
    turningOn.value = true
    failure.value = ''
    try {
      done(await pinUseCases.enable({ pin: pin.value, code: code.value, uuid: target.uuid }))
    } catch (error) {
      const reason = reasonOf(error)
      if (reason.kind === 'wrongCode') {
        wrongCode.value = true
      } else {
        // A code that can't be used anymore leaves only Resend.
        if (reason.kind === 'codeExpired') sent.value = null
        failure.value = authErrorMessage(reason)
      }
    } finally {
      turningOn.value = false
    }
  }

  async function next() {
    if (!canContinue.value) return
    failure.value = ''
    if (step.value === 1) {
      confirmation.value = ''
      step.value = 2
    } else if (step.value === 2) {
      if (codeStands() || (await send())) step.value = 3
    } else {
      await turnOn()
    }
  }

  function back() {
    if (busy.value || step.value === 1) return
    failure.value = ''
    step.value = step.value === 3 ? 2 : 1
  }

  return {
    step,
    pin,
    confirmation,
    code,
    sent,
    sending,
    turningOn,
    resent,
    wrongCode,
    mismatch,
    failure,
    busy,
    canContinue,
    next,
    back,
    resend,
  }
}
