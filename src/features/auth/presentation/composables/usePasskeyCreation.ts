import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { managePasskeyUseCases } from '../../di'
import type { PasskeyCreation } from '../../domain/ManagePasskeyRepository'
import type { AuthError } from '../../domain/model/AuthError'
import type { Passkey } from '../../domain/model/Passkey'
import type { PinCode } from '../../domain/model/Pin'
import type { PasskeyPrompt } from '../../domain/PasskeyRepository'
import { authErrorMessage, reasonOf } from '../authErrorCopy'
import { usePasskeyCode } from './usePasskeyCode'

export type PasskeyCreationStage =
  /** What comes before the code: the password in My Account, or the offer. */
  | 'start'
  | 'code'
  /** The system's dialog is open. */
  | 'waiting'
  | 'saving'
  /** The new passkey has to be used once. */
  | 'confirm'
  | 'failed'
  | 'added'

/**
 * The attempt that is saving a passkey. Its screen stays meanwhile: the answer says whether the
 * account has it. A cancelled attempt can end later than the next one starts, so only its own ends it.
 */
const saving = shallowRef<AbortController | null>(null)
export const isSavingPasskey = () => saving.value !== null

/** Making a passkey once the password is proved: the emailed code, then the system's dialog. */
export function usePasskeyCreation(
  requestCode: () => Promise<PinCode>,
  onAdded: (passkey: Passkey) => void = () => {},
) {
  const stage = ref<PasskeyCreationStage>('start')
  /** Why no passkey was added. In `confirm`, why using it failed. */
  const reason = shallowRef<AuthError | null>(null)
  const added = shallowRef<Passkey | null>(null)
  const closed = ref(false)
  let grant = ''
  let unfinished: Extract<PasskeyCreation, { kind: 'useNeeded' }> | null = null
  let dialog: AbortController | null = null

  const verifying = ref(false)
  const emailed = usePasskeyCode(verifying, requestCode)
  const { code, sent, failure } = emailed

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
    if (!closed.value) await create()
  }

  /** Runs one dialog of the browser's, and what follows it. */
  async function ask(run: (prompt: PasskeyPrompt) => Promise<void>, back: PasskeyCreationStage) {
    const current = new AbortController()
    dialog = current
    stage.value = 'waiting'
    reason.value = null
    try {
      await run({
        signal: current.signal,
        onUsed: () => {
          stage.value = 'saving'
          saving.value = current
        },
      })
    } catch (error) {
      if (current.signal.aborted) return
      const refusal = reasonOf(error)
      if (refusal.kind === 'codeExpired') {
        // The five minutes for trying again are over.
        grant = ''
        emailed.refuse(refusal)
        stage.value = 'code'
        return
      }
      reason.value = refusal
      stage.value = refusal.kind === 'passkeyFailed' ? back : 'failed'
      if (stage.value === 'failed' && canRetry.value) void managePasskeyUseCases.prepare(grant)
    } finally {
      if (saving.value === current) saving.value = null
      if (dialog === current) dialog = null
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

  /** Closes the system's dialog, or drops the passkey that was not used yet. */
  function cancel() {
    if (!['waiting', 'confirm'].includes(stage.value)) return
    dialog?.abort()
    unfinished?.discard()
    unfinished = null
    reason.value = { kind: 'passkeyFailed' }
    stage.value = 'failed'
    void managePasskeyUseCases.prepare(grant)
  }

  onUnmounted(() => {
    closed.value = true
    dialog?.abort()
    unfinished?.discard()
  })

  return {
    ...emailed,
    stage,
    verifying,
    reason,
    added,
    closed,
    canRetry,
    checkCode,
    retry: create,
    confirm,
    cancel,
  }
}
