import { computed, ref, shallowRef, watch } from 'vue'
import { pinUseCases } from '@/features/auth/di'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'
import { useEmailedCode } from './useEmailedCode'

/** The PIN is being turned off, so its sheet stays, as while it is turned on (`useSetPin`). */
const turningOff = shallowRef(false)
export const isTurningOffPin = () => turningOff.value

const BLOCKED = 'Too many wrong PINs. Log out and sign in with your password, then try again.'

/** The two steps of Turn off PIN: the current PIN, then the emailed code. */
export function useTurnOffPin(done: () => void) {
  const step = ref<1 | 2>(1)
  const pin = ref('')
  /** Why the server refused the PIN. It checks the PIN and the code together. */
  const pinFailure = ref('')
  const { code, sent, sending, resent, wrongCode, failure, busy, stands, send, resend, refuse } =
    useEmailedCode(turningOff, () => pinUseCases.requestCode())

  watch(pin, (value) => {
    if (value) pinFailure.value = ''
  })

  const canContinue = computed(() => {
    if (busy.value || pin.value.length !== PIN_LENGTH) return false
    return step.value === 1 || (sent.value !== null && code.value.length === PIN_LENGTH)
  })

  async function turnOff() {
    const target = sent.value
    if (!target) return
    turningOff.value = true
    failure.value = ''
    try {
      await pinUseCases.disable({ pin: pin.value, code: code.value, uuid: target.uuid })
      done()
    } catch (error) {
      const reason = reasonOf(error)
      if (reason.kind === 'wrongPin' || reason.kind === 'pinBlocked') {
        // The code was right and still works, so only the PIN is asked for again.
        pin.value = ''
        pinFailure.value = reason.kind === 'pinBlocked' ? BLOCKED : authErrorMessage(reason)
        step.value = 1
      } else {
        refuse(reason)
      }
    } finally {
      turningOff.value = false
    }
  }

  async function next() {
    if (!canContinue.value) return
    failure.value = ''
    if (step.value === 2) await turnOff()
    else if (stands() || (await send())) step.value = 2
  }

  function back() {
    if (busy.value) return
    failure.value = ''
    step.value = 1
  }

  return {
    step,
    pin,
    pinFailure,
    code,
    sent,
    sending,
    turningOff,
    resent,
    wrongCode,
    failure,
    busy,
    canContinue,
    next,
    back,
    resend,
  }
}
