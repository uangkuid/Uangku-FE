import { onMounted, onUnmounted, ref, watch } from 'vue'
import { passkeyUseCases } from '../../di'
import type { PasskeyPrompt, PasskeyPurpose } from '../../domain/PasskeyRepository'
import type { AuthError } from '../../domain/model/AuthError'
import { reasonOf } from '../authErrorCopy'

/** A challenge is replaced before the repository finds it too old. */
const KEEP_READY_MS = 120_000
/** How long the button rests after too many tries, when the server does not say. */
const COOL_DOWN_S = 60

/**
 * Runs the passkey dialog for the login screen: what it is waiting for, and a challenge that is ready
 * before the click (`purpose`, null while no passkey is asked for).
 */
export function usePasskeyPrompt(purpose: () => PasskeyPurpose | null) {
  /** `waiting` for the system's dialog, then `opening` the data. */
  const stage = ref<'idle' | 'waiting' | 'opening'>('idle')
  const isCoolingDown = ref(false)
  let dialog: AbortController | null = null
  let preparedAt = 0
  let refresh: ReturnType<typeof setInterval> | undefined
  let coolDown: ReturnType<typeof setTimeout> | undefined

  function prepare() {
    const wanted = purpose()
    if (!wanted || stage.value !== 'idle' || isCoolingDown.value || document.hidden) return
    preparedAt = Date.now()
    void passkeyUseCases.prepare(wanted)
  }

  /** Timers stand still in a hidden tab. */
  function onVisible() {
    if (Date.now() - preparedAt >= KEEP_READY_MS) prepare()
  }

  watch(purpose, prepare, { immediate: true })
  onMounted(() => {
    refresh = setInterval(prepare, KEEP_READY_MS)
    document.addEventListener('visibilitychange', onVisible)
  })
  onUnmounted(() => {
    clearInterval(refresh)
    clearTimeout(coolDown)
    document.removeEventListener('visibilitychange', onVisible)
    dialog?.abort()
  })

  /** Closes the dialog, if it is open. What follows it is not stopped. */
  function cancel() {
    if (stage.value !== 'waiting') return
    dialog?.abort()
    stage.value = 'idle'
  }

  /**
   * Resolves with what `ask` does, or with null when it was cancelled here or another one still runs.
   * `onFailure` gets the reason otherwise.
   */
  async function run<T>(
    ask: (prompt: PasskeyPrompt) => Promise<T>,
    onFailure: (reason: AuthError) => void,
  ): Promise<T | null> {
    if (stage.value !== 'idle' || isCoolingDown.value) return null
    const current = new AbortController()
    dialog = current
    stage.value = 'waiting'
    try {
      return await ask({ signal: current.signal, onUsed: () => (stage.value = 'opening') })
    } catch (error) {
      if (current.signal.aborted) return null
      const reason = reasonOf(error)
      if (reason.kind === 'rateLimited') rest(reason.retryAfter ?? COOL_DOWN_S)
      onFailure(reason)
      return null
    } finally {
      if (dialog === current) {
        dialog = null
        stage.value = 'idle'
        // The one that was ready is spent.
        prepare()
      }
    }
  }

  function rest(seconds: number) {
    isCoolingDown.value = true
    coolDown = setTimeout(() => {
      isCoolingDown.value = false
      prepare()
    }, seconds * 1000)
  }

  return { stage, isCoolingDown, run, cancel }
}
