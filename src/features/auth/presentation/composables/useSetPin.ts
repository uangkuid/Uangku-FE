import { computed, ref, shallowRef } from 'vue'
import { pinUseCases } from '@/features/auth/di'
import { PIN_LENGTH, type PinEnableResult } from '@/features/auth/domain/model/Pin'
import { reasonOf } from '@/features/auth/presentation/authErrorCopy'
import { useEmailedCode } from './useEmailedCode'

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
  const { code, sent, sending, resent, wrongCode, failure, busy, stands, send, resend, refuse } =
    useEmailedCode(turningOn, () => pinUseCases.requestCode())

  const mismatch = computed(
    () => confirmation.value.length === PIN_LENGTH && confirmation.value !== pin.value,
  )
  const canContinue = computed(() => {
    if (busy.value) return false
    if (step.value === 1) return pin.value.length === PIN_LENGTH
    if (step.value === 2) return confirmation.value === pin.value
    return sent.value !== null && code.value.length === PIN_LENGTH
  })

  async function turnOn() {
    const target = sent.value
    if (!target) return
    turningOn.value = true
    failure.value = ''
    try {
      done(await pinUseCases.enable({ pin: pin.value, code: code.value, uuid: target.uuid }))
    } catch (error) {
      refuse(reasonOf(error))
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
      if (stands() || (await send())) step.value = 3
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
