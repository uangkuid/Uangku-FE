import { computed, ref, shallowRef, watch } from 'vue'
import { authUseCases, passwordUseCases } from '@/features/auth/di'
import { PASSWORD_MIN_LENGTH } from '@/features/auth/domain/model/Password'
import { PIN_LENGTH } from '@/features/auth/domain/model/Pin'
import { authErrorMessage, reasonOf } from '@/features/auth/presentation/authErrorCopy'
import { useEmailedCode } from './useEmailedCode'

/**
 * The password is being changed, so its sheet stays: the code works once, and the answer is the only
 * word of which password works now.
 */
const changing = shallowRef(false)
export const isChangingPassword = () => changing.value

/** The three steps of Change Password: the current password, the new one twice, the emailed code. */
export function useChangePassword() {
  const step = ref<1 | 2 | 3>(1)
  const current = ref('')
  /** Typed only when this tab was unlocked with a passkey, which does not use it. */
  const secretKey = ref('')
  const needsSecretKey = authUseCases.secretKey() === null
  const secretKeyError = ref('')
  const password = ref('')
  const confirmation = ref('')
  const checking = ref(false)
  const wrongPassword = ref(false)
  /** Proves the current password to the server, once checked here. */
  let proof = ''
  const {
    code,
    sent,
    sending,
    resent,
    wrongCode,
    failure,
    busy: codeBusy,
    stands,
    send,
    resend,
    refuse,
  } = useEmailedCode(changing, () => passwordUseCases.requestCode())

  const busy = computed(() => codeBusy.value || checking.value)

  /** Shown as soon as what is typed can no longer become the password. */
  const mismatch = computed(
    () =>
      confirmation.value !== password.value &&
      (confirmation.value.length >= password.value.length ||
        !password.value.startsWith(confirmation.value)),
  )
  const canContinue = computed(() => {
    if (busy.value) return false
    if (step.value === 1) {
      if (current.value === '' || wrongPassword.value) return false
      return !needsSecretKey || (secretKey.value.trim() !== '' && !secretKeyError.value)
    }
    if (step.value === 2) {
      return password.value.length >= PASSWORD_MIN_LENGTH && confirmation.value === password.value
    }
    return sent.value !== null && code.value.length === PIN_LENGTH
  })

  watch([current, secretKey], () => {
    wrongPassword.value = false
    secretKeyError.value = ''
    failure.value = ''
  })
  watch([password, confirmation], () => (failure.value = ''))

  async function check() {
    checking.value = true
    const credentials = () => `${current.value}\n${secretKey.value}`
    const typed = credentials()
    try {
      const checked = await passwordUseCases.check(
        current.value,
        needsSecretKey ? secretKey.value : null,
      )
      // An earlier change had been made: signing out follows, which closes this sheet.
      if (checked === null) return
      // The Secret Key that was checked is the one the account keeps, so an edited one must be too.
      if (typed !== credentials()) return
      proof = checked
      step.value = 2
    } catch (error) {
      const reason = reasonOf(error)
      if (typed !== credentials()) return
      if (reason.kind === 'wrongPassword') wrongPassword.value = true
      else if (reason.kind === 'invalidSecretKey') secretKeyError.value = authErrorMessage(reason)
      else failure.value = authErrorMessage(reason)
    } finally {
      checking.value = false
    }
  }

  async function change() {
    const target = sent.value
    if (!target) return
    changing.value = true
    try {
      // Signing out follows, which closes this sheet.
      await passwordUseCases.change({
        currentProof: proof,
        newPassword: password.value,
        secretKey: needsSecretKey ? secretKey.value : null,
        code: code.value,
        uuid: target.uuid,
      })
    } catch (error) {
      refuse(reasonOf(error))
    } finally {
      changing.value = false
    }
  }

  async function next() {
    if (!canContinue.value) return
    failure.value = ''
    if (step.value === 1) await check()
    else if (step.value === 2) {
      // The passwords can be edited while the code is sent, so they are checked again after it.
      if ((stands() || (await send())) && canContinue.value) step.value = 3
    } else await change()
  }

  function back() {
    if (busy.value || step.value === 1) return
    failure.value = ''
    step.value = step.value === 3 ? 2 : 1
  }

  return {
    step,
    current,
    secretKey,
    needsSecretKey,
    secretKeyError,
    password,
    confirmation,
    code,
    sent,
    checking,
    sending,
    changing,
    resent,
    wrongPassword,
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
