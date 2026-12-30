import { keyring } from '@/core/crypto/keyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import type { User } from '@/core/model'
import { withAuthLock } from '@/core/platform/authLock'
import { safeStorage } from '@/core/platform/safeStorage'
import { type PasskeyAssertion, webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../domain/model/AuthError'
import type {
  PasskeyPrompt,
  PasskeyPurpose,
  PasskeyRepository,
  PasskeySignIn,
} from '../domain/PasskeyRepository'
import type { OfflineVault } from './local/OfflineVault'
import { openSession } from './openSession'
import type { PasskeyChallengeDto, PasskeyLoginDto, PasskeyVaultDto } from './remote/dto'
import { isUnknownPasskey, toPasskeyError } from './remote/mappers'
import { passkeyApi } from './remote/passkeyApi'

/** The id of the account that last used a passkey in this browser: no secret, only a preference. */
export const PASSKEY_USED_STORAGE_KEY = 'uangku.passkey-used'

/**
 * A challenge lives 5 minutes on the server, and the dialog may stay open for a while: an older one
 * is not used anymore.
 */
export const CHALLENGE_FRESH_MS = 150_000

interface Prepared {
  /** Whose challenge it is; null while signing in. */
  userId: string | null
  challenge: PasskeyChallengeDto
  at: number
}

/** `docs/api-contract.md` §4.13. */
export class PasskeyRepositoryImpl implements PasskeyRepository {
  private readonly prepared = new Map<PasskeyPurpose, Prepared>()

  constructor(private readonly offline: OfflineVault) {}

  isSupported(): boolean {
    return webauthn.isSupported()
  }

  canUnlock(): boolean {
    const session = useSessionStore()
    return (
      session.status === 'locked' &&
      !session.offline &&
      this.isSupported() &&
      safeStorage.get(PASSKEY_USED_STORAGE_KEY) === session.user?.id
    )
  }

  async prepare(purpose: PasskeyPurpose): Promise<void> {
    if (!this.isSupported()) return
    await this.requestChallenge(purpose).then(
      (prepared) => this.prepared.set(purpose, prepared),
      () => undefined,
    )
  }

  async signIn({ onUsed, signal }: PasskeyPrompt = {}): Promise<PasskeySignIn> {
    // Outside the auth lock: the dialog may stay open for minutes, and no tab could refresh.
    const { challenge, assertion } = await this.use('signIn', signal)
    const { credential, prfOutput } = assertion
    try {
      onUsed?.()
      return await withAuthLock(async () => {
        const answer = await passkeyApi.login(
          challenge.challenge_id,
          credential,
          prfOutput !== null,
        )
        if (!prfOutput) return passwordNeeded(answer.data)
        if (!('token' in answer.data)) throw new Error('No session in the answer')
        const login = answer.data
        const unlocked = await openVault(prfOutput, login)
        const user = await openSession(this.offline, login, login, unlocked, null)
        safeStorage.set(PASSKEY_USED_STORAGE_KEY, user.id)
        return { kind: 'signedIn', user }
      })
    } catch (error) {
      if (isUnknownPasskey(error)) {
        webauthn.forgetUnknown(challenge.options.rpId, credential.id)
      }
      throw new AuthFailure(toPasskeyError(error))
    } finally {
      prfOutput?.fill(0)
    }
  }

  async unlock({ onUsed, signal }: PasskeyPrompt = {}): Promise<User> {
    const session = useSessionStore()
    const userId = session.user?.id
    const { challenge, assertion } = await this.use('unlock', signal)
    const { credential, prfOutput } = assertion
    if (!prfOutput) {
      this.stopOffering()
      throw new AuthFailure({ kind: 'passkeyCannotUnlock' })
    }
    try {
      onUsed?.()
      const vault = (await passkeyApi.unlock(challenge.challenge_id, credential)).data
      const unlocked = await openVault(prfOutput, vault)
      // The session may have ended or changed hands meanwhile, e.g. from another tab.
      if (session.status !== 'locked' || !session.user || session.user.id !== userId) {
        unlocked.destroy()
        throw new Error('The session is not the one that was locked')
      }
      keyring.set(unlocked, userId, null, {
        publicKey: vault.public_key,
        wrappedPrivateKey: vault.wrapped_private_key,
        signPublicKey: vault.sign_public_key,
        wrappedSignPrivateKey: vault.wrapped_sign_private_key,
      })
      session.unlock(session.user)
      return session.user
    } catch (error) {
      const reason = toPasskeyError(error)
      if (['passkeyUnknown', 'passkeyCannotUnlock'].includes(reason.kind)) this.stopOffering()
      throw new AuthFailure(reason)
    } finally {
      prfOutput.fill(0)
    }
  }

  /** The dialog, with the challenge that is ready or else a new one. Each is used once. */
  private async use(
    purpose: PasskeyPurpose,
    signal?: AbortSignal,
  ): Promise<{ challenge: PasskeyChallengeDto; assertion: PasskeyAssertion }> {
    try {
      const challenge =
        this.takePrepared(purpose) ?? (await this.requestChallenge(purpose)).challenge
      signal?.throwIfAborted()
      const input = uangkuCrypto().passkeyPrfInput
      return { challenge, assertion: await webauthn.use(challenge.options, input, signal) }
    } catch (error) {
      // The account has no passkey left.
      if (purpose === 'unlock' && isUnknownPasskey(error)) this.stopOffering()
      throw new AuthFailure(toPasskeyError(error))
    }
  }

  private takePrepared(purpose: PasskeyPurpose): PasskeyChallengeDto | null {
    const prepared = this.prepared.get(purpose)
    this.prepared.delete(purpose)
    const usable =
      prepared?.userId === ownerOf(purpose) && Date.now() - prepared.at < CHALLENGE_FRESH_MS
    return usable ? prepared.challenge : null
  }

  private async requestChallenge(purpose: PasskeyPurpose): Promise<Prepared> {
    const userId = ownerOf(purpose)
    const at = Date.now()
    const { data } = await (purpose === 'signIn'
      ? passkeyApi.loginOptions()
      : passkeyApi.unlockOptions())
    return { userId, challenge: data, at }
  }

  /** This browser asks for the password or PIN first again. */
  private stopOffering() {
    safeStorage.remove(PASSKEY_USED_STORAGE_KEY)
  }
}

function passwordNeeded(answer: PasskeyLoginDto | { email: string }): PasskeySignIn {
  if (!('email' in answer)) throw new Error('No email in the answer')
  return { kind: 'passwordNeeded', email: answer.email }
}

function ownerOf(purpose: PasskeyPurpose): string | null {
  return purpose === 'unlock' ? (useSessionStore().user?.id ?? null) : null
}

/** It proves the public keys of the answer like `completeLogin` does. */
function openVault(prfOutput: Uint8Array, vault: PasskeyVaultDto) {
  return uangkuCrypto().openPasskeyUnlock(
    prfOutput,
    vault.passkey_wrapped_private_key,
    vault.public_key,
    vault.passkey_wrapped_sign_private_key,
    vault.sign_public_key,
  )
}
