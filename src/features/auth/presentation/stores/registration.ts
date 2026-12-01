import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { registrationUseCases } from '../../di'
import type { CodeTicket } from '../../domain/RegistrationRepository'
import { registrationSecrets } from '../registrationSecrets'

/**
 * How far the sign-up has come, which decides the steps that can be opened:
 * `form` (nothing yet), `key` (details given), `verify` (keys made), `kit` (account created).
 */
export type RegistrationStage = 'form' | 'key' | 'verify' | 'kit'

/** What the sign-up steps carry from one screen to the next. Nothing survives a reload. */
export const useRegistrationStore = defineStore('registration', () => {
  const stage = ref<RegistrationStage>('form')
  const name = ref('')
  const email = ref('')
  /** The latest code that can still be tried. */
  const ticket = shallowRef<CodeTicket | null>(null)
  /** The address whose sign-up session is already open on the server. */
  const reservedEmail = ref<string | null>(null)
  /** An address the server refused because it has an account. */
  const takenEmail = ref<string | null>(null)

  const hasDraft = computed(() => stage.value !== 'form' || reservedEmail.value !== null)

  function reserve(address: string, sent: CodeTicket | null) {
    reservedEmail.value = address
    takenEmail.value = null
    ticket.value = sent
  }

  /** The first step is done. Keys made for earlier details are dropped. */
  function start(details: { name: string; email: string; password: string }) {
    registrationUseCases.discard()
    registrationSecrets.clear()
    registrationSecrets.password = details.password
    name.value = details.name
    email.value = details.email
    stage.value = 'key'
  }

  function keysReady(secretKey: string) {
    registrationSecrets.secretKey = secretKey
    registrationSecrets.password = ''
    stage.value = 'verify'
  }

  function codeSent(sent: CodeTicket | null) {
    ticket.value = sent
  }

  function created() {
    ticket.value = null
    stage.value = 'kit'
  }

  /** Back to the first step: the address turned out to have an account. */
  function rejectEmail(address: string) {
    registrationUseCases.discard()
    registrationSecrets.clear()
    takenEmail.value = address
    reservedEmail.value = null
    ticket.value = null
    stage.value = 'form'
  }

  function reset() {
    registrationUseCases.discard()
    registrationSecrets.clear()
    stage.value = 'form'
    name.value = ''
    email.value = ''
    ticket.value = null
    reservedEmail.value = null
    takenEmail.value = null
  }

  return {
    stage,
    name,
    email,
    ticket,
    reservedEmail,
    takenEmail,
    hasDraft,
    reserve,
    start,
    keysReady,
    codeSent,
    created,
    rejectEmail,
    reset,
  }
})
