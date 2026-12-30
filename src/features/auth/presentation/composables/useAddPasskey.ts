import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { authUseCases, managePasskeyUseCases } from '../../di'
import type { PasskeyCreation } from '../../domain/ManagePasskeyRepository'
import type { AuthError } from '../../domain/model/AuthError'
import type { Passkey } from '../../domain/model/Passkey'
import type { PasskeyPrompt } from '../../domain/PasskeyRepository'
import { isSecretKey, normalizeSecretKey } from '../../domain/secretKey'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { usePasskeyCode } from './usePasskeyCode'

export type AddPasskeyStage =
  | 'password'
  | 'code'
  /** The system's dialog is open. */
  | 'waiting'
  | 'saving'
  /** The new passkey has to be used once. */
  | 'confirm'
  | 'failed'
  /** Added; it can be given a name. */
  | 'added'

/** While a passkey is being saved its sheet stays: the answer says whether the account has it. */
const saving = shallowRef(false)
export const isSavingPasskey = () => saving.value

/**
 * Adding a passkey: the password, the emailed code, then the system's dialog. The password, its proof
 * and the Secret Key live here only, until the sheet closes.
 */
export function useAddPasskey(onAdded: (passkey: Passkey) => void) {
  const stage = ref<AddPasskeyStage>('password')
  const password = ref('')
  const secretKey = ref('')
  /** Unlocked with a passkey, which does not use the Secret Key. */
  const needsSecretKey = authUseCases.secretKey() === null
  const passwordError = ref('')
  const secretKeyError = ref('')
  const checking = ref(false)
  /** Why no passkey was added. In `confirm`, why using it failed. */
  const reason = shallowRef<AuthError | null>(null)
  const added = shallowRef<Passkey | null>(null)
  let proof = ''
  let grant = ''
  let unfinished: Extract<PasskeyCreation, { kind: 'useNeeded' }> | null = null
  let dialog: AbortController | null = null
  let closed = false

  const verifying = ref(false)
  const emailed = usePasskeyCode(verifying, () => managePasskeyUseCases.requestAddCode(proof))
  const { code, sent, failure } = emailed

  const busy = computed(() => emailed.busy.value || checking.value)
  const canContinue = computed(() => {
    if (stage.value === 'code') return emailed.canSubmit.value
    if (busy.value || !password.value || passwordError.value) return false
    return !needsSecretKey || (secretKey.value.trim() !== '' && !secretKeyError.value)
  })

  watch([password, secretKey], () => {
    passwordError.value = ''
    secretKeyError.value = ''
    failure.value = ''
    // What was proved is no longer what is typed.
    proof = ''
  })

  async function checkPassword() {
    if (needsSecretKey && !isSecretKey(normalizeSecretKey(secretKey.value))) {
      secretKeyError.value = authErrorMessage({ kind: 'invalidSecretKey' })
      return
    }
    if (proof && emailed.stands()) {
      stage.value = 'code'
      return
    }
    checking.value = true
    failure.value = ''
    try {
      const credentials = () => `${password.value}\n${secretKey.value}`
      const typed = credentials()
      const proved = await managePasskeyUseCases.prove(
        password.value,
        needsSecretKey ? secretKey.value : null,
      )
      // Edited meanwhile: the button is there for what is typed now.
      if (closed || typed !== credentials()) return
      proof = proved
      // The server checks the proof before it sends anything.
      const refusal = await emailed.send()
      if (!sent.value || refusal) {
        proof = ''
        if (refusal?.kind === 'wrongPassword') {
          failure.value = ''
          // It is about what was sent, not about what was typed since.
          if (typed === credentials()) {
            passwordError.value = needsSecretKey
              ? 'Password or Secret Key is incorrect.'
              : 'Password is incorrect.'
          }
        }
        return
      }
      if (proof) stage.value = 'code'
    } catch (error) {
      failure.value = authErrorMessage(reasonOf(error))
    } finally {
      checking.value = false
    }
  }

  async function checkCode() {
    const target = sent.value
    if (!target) return
    verifying.value = true
    failure.value = ''
    try {
      grant = await managePasskeyUseCases.start(code.value, target.uuid)
    } catch (error) {
      const refusal = reasonOf(error)
      if (!emailed.refuse(refusal)) failure.value = authErrorMessage(refusal)
      return
    } finally {
      verifying.value = false
    }
    // It works once.
    sent.value = null
    if (!closed) await create()
  }

  /** Runs one dialog of the browser's, and what follows it. */
  async function ask(run: (prompt: PasskeyPrompt) => Promise<void>, back: AddPasskeyStage) {
    const current = new AbortController()
    dialog = current
    stage.value = 'waiting'
    reason.value = null
    try {
      await run({
        signal: current.signal,
        onUsed: () => {
          stage.value = 'saving'
          saving.value = true
        },
      })
    } catch (error) {
      if (current.signal.aborted) return
      const refusal = reasonOf(error)
      if (refusal.kind === 'codeExpired') {
        // The five minutes for trying again are over.
        emailed.refuse(refusal)
        stage.value = 'code'
        return
      }
      reason.value = refusal
      stage.value = refusal.kind === 'passkeyFailed' ? back : 'failed'
      if (stage.value === 'failed' && canRetry.value) void managePasskeyUseCases.prepare(grant)
    } finally {
      saving.value = false
      dialog = null
    }
  }

  const create = () =>
    ask(async (prompt) => {
      unfinished = null
      const made = await managePasskeyUseCases.create(grant, prompt)
      if (made.kind === 'added') finished(made.passkey)
      else if (prompt.signal?.aborted) made.discard()
      else {
        unfinished = made
        stage.value = 'confirm'
      }
    }, 'failed')

  const confirm = () =>
    ask(async (prompt) => {
      const made = unfinished
      if (!made) return
      const onUsed = () => {
        // From here on it may be saved, so closing must not have the password manager drop it.
        unfinished = null
        prompt.onUsed?.()
      }
      finished(await made.finish({ ...prompt, onUsed }))
    }, 'confirm')

  function finished(passkey: Passkey) {
    unfinished = null
    added.value = passkey
    stage.value = 'added'
    onAdded(passkey)
  }

  /** Another passkey in the same place, or one more than allowed, would be refused again. */
  const canRetry = computed(
    () => reason.value !== null && !['passkeyExists', 'passkeyLimit'].includes(reason.value.kind),
  )

  async function next() {
    if (!canContinue.value) return
    if (stage.value === 'password') await checkPassword()
    else if (stage.value === 'code') await checkCode()
  }

  function back() {
    if (busy.value || stage.value !== 'code') return
    failure.value = ''
    stage.value = 'password'
  }

  onUnmounted(() => {
    closed = true
    dialog?.abort()
    unfinished?.discard()
  })

  return {
    ...emailed,
    stage,
    password,
    secretKey,
    needsSecretKey,
    passwordError,
    secretKeyError,
    verifying,
    checking,
    reason,
    added,
    busy,
    canContinue,
    canRetry,
    next,
    back,
    retry: create,
    confirm,
  }
}
