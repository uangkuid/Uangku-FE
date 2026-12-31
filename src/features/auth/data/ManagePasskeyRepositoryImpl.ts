import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner, type Owner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { safeStorage } from '@/core/platform/safeStorage'
import { localChallenge, type NewPasskey, webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'
import type { ManagePasskeyRepository, PasskeyCreation } from '../domain/ManagePasskeyRepository'
import { AuthFailure, type AuthError } from '../domain/model/AuthError'
import type { Passkey, PasskeyList } from '../domain/model/Passkey'
import type { PinCode } from '../domain/model/Pin'
import type { PasskeyPrompt } from '../domain/PasskeyRepository'
import { finishPasskeyOffer, isPasskeyOfferDue } from './passkeyOffer'
import { CHALLENGE_FRESH_MS, PASSKEY_USED_STORAGE_KEY } from './PasskeyRepositoryImpl'
import { passkeyNameFor } from './passkeyName'
import { authApi } from './remote/authApi'
import type { PasskeyCreationDto } from './remote/dto'
import { toManagePasskeyError, toPasskey } from './remote/mappers'
import { managePasskeyApi } from './remote/passkeyApi'

/** `docs/api-contract.md` §4.13. */
export class ManagePasskeyRepositoryImpl implements ManagePasskeyRepository {
  /** The challenge of the next dialog. Each is used once. */
  private ready: { challenge: PasskeyCreationDto; at: number } | null = null

  async list(): Promise<PasskeyList> {
    return mapped(async () => {
      const { passkeys, max } = (await managePasskeyApi.list()).data
      // Without one, the login must not offer to unlock with it.
      if (!passkeys.length) safeStorage.remove(PASSKEY_USED_STORAGE_KEY)
      const newestFirst = passkeys
        .map(toPasskey)
        .sort((one, other) => (other.addedAt ?? 0) - (one.addedAt ?? 0))
      return { passkeys: newestFirst, max }
    })
  }

  async rename(id: string, name: string): Promise<Passkey> {
    return mapped(async () => toPasskey((await managePasskeyApi.rename(id, name)).data))
  }

  async prove(password: string, typedSecretKey: string | null): Promise<string> {
    return mapped(async () => {
      const email = useSessionStore().user?.email
      const owner = currentOwner()
      const secretKey = keyring.secretKey ?? typedSecretKey
      if (!email || !secretKey) throw new Error('No email or Secret Key to prove it with')
      const { salt, iterations } = (await authApi.salt(email)).data
      const { authKey, preparation } = await uangkuCrypto().prepareLogin(
        password,
        secretKey,
        salt,
        iterations,
      )
      preparation.destroy()
      checkOwner(owner)
      return authKey
    })
  }

  async requestAddCode(proof: string): Promise<PinCode> {
    return mapped(async () => toCode((await managePasskeyApi.sendAddCode(proof)).data))
  }

  async start(code: string, uuid: string): Promise<string> {
    return mapped(async () => (await this.requestChallenge({ otp: code, uuid })).grant)
  }

  async prepare(grant: string): Promise<void> {
    await this.requestChallenge({ grant }).catch(() => undefined)
  }

  async create(grant: string, { onUsed, signal }: PasskeyPrompt = {}): Promise<PasskeyCreation> {
    return mapped(async () => {
      const owner = currentOwner()
      const challenge = this.takeReady(grant) ?? (await this.requestChallenge({ grant }))
      this.ready = null
      signal?.throwIfAborted()
      const made = await webauthn.create(challenge.options, uangkuCrypto().passkeyPrfInput, signal)
      const discard = () => webauthn.forgetUnknown(challenge.options.rp.id, made.credential.id)
      const { prfOutput } = made
      if (prfOutput) {
        onUsed?.()
        const passkey = await this.save(owner, challenge.challenge_id, made, prfOutput, discard)
        return { kind: 'added', passkey }
      }
      if (!made.prfEnabled) {
        discard()
        throw new AuthFailure({ kind: 'passkeyCannotUnlock' })
      }
      return {
        kind: 'useNeeded',
        finish: (prompt) => this.finish(owner, challenge, made, discard, prompt),
        discard,
      }
    })
  }

  async requestRemoveCode(id: string): Promise<PinCode> {
    return mapped(async () => toCode((await managePasskeyApi.sendRemoveCode(id)).data))
  }

  async remove(id: string, code: string, uuid: string): Promise<void> {
    await mapped(() => managePasskeyApi.remove(id, code, uuid))
  }

  isOfferDue(): boolean {
    return isPasskeyOfferDue()
  }

  async requestOfferedCode(): Promise<PinCode> {
    return mapped(async () => {
      const proof = keyring.passwordProof
      if (!proof) throw new Error('No sign-in with the password to prove it with')
      return toCode((await managePasskeyApi.sendAddCode(proof)).data)
    })
  }

  finishOffer(): void {
    finishPasskeyOffer()
  }

  dropOffer(): void {
    keyring.dropPasswordProof()
  }

  /** Uses the new passkey once for what opens the data. The server has no part in it. */
  private async finish(
    owner: Owner,
    { challenge_id: challengeId, options }: PasskeyCreationDto,
    made: NewPasskey,
    discard: () => void,
    { onUsed, signal }: PasskeyPrompt = {},
  ): Promise<Passkey> {
    return mapped(async () => {
      const { id, response } = made.credential
      const { prfOutput } = await webauthn.use(
        {
          challenge: localChallenge(),
          rpId: options.rp.id,
          timeout: options.timeout,
          allowCredentials: [{ id, type: 'public-key', transports: response.transports }],
        },
        uangkuCrypto().passkeyPrfInput,
        signal,
      )
      if (!prfOutput) {
        discard()
        throw new AuthFailure({ kind: 'passkeyCannotUnlock' })
      }
      onUsed?.()
      return this.save(owner, challengeId, made, prfOutput, discard)
    })
  }

  /** Seals the account's keys for the passkey and stores it. Zeroes `prfOutput`. */
  private async save(
    owner: Owner,
    challengeId: string,
    made: NewPasskey,
    prfOutput: Uint8Array,
    discard: () => void,
  ): Promise<Passkey> {
    const { credential } = made
    let passkey: Passkey
    try {
      checkOwner(owner)
      const sealed = await uangkuCrypto().sealPasskeyUnlock(owner.session, prfOutput)
      checkOwner(owner)
      const { data } = await managePasskeyApi.create({
        challenge_id: challengeId,
        credential,
        name: passkeyNameFor(made),
        wrapped_private_key: sealed.wrappedPrivateKeyBase64,
        wrapped_sign_private_key: sealed.wrappedSignPrivateKeyBase64,
      })
      passkey = toPasskey(data)
    } catch (error) {
      passkey = await this.settle(error, credential.id, discard)
    } finally {
      prfOutput.fill(0)
    }
    // Made by this browser's own device or password manager, so it can unlock here.
    if (credential.authenticatorAttachment === 'platform') {
      safeStorage.set(PASSKEY_USED_STORAGE_KEY, owner.userId)
    }
    return passkey
  }

  /** The passkey, if a save without a clear answer was made all the same. Throws otherwise. */
  private async settle(
    error: unknown,
    credentialId: string,
    discard: () => void,
  ): Promise<Passkey> {
    const reason = toManagePasskeyError(error)
    const noAnswer = error instanceof ApiError && (error.status === 0 || error.status >= 500)
    if (noAnswer || reason.kind === 'passkeyExists') {
      let saved
      try {
        saved = (await managePasskeyApi.list()).data.passkeys
      } catch {
        throw new AuthFailure({ kind: 'passkeyNotSaved', unsure: true })
      }
      const found = saved.find(({ credential_id: id }) => id === credentialId)
      if (found) return toPasskey(found)
    }
    // Without an answer it may still arrive, and the password manager must keep it then.
    if (!noAnswer) discard()
    const telling: AuthError['kind'][] = ['codeExpired', 'passkeyExists', 'passkeyLimit']
    throw new AuthFailure(
      telling.includes(reason.kind) ? reason : { kind: 'passkeyNotSaved', unsure: noAnswer },
    )
  }

  private async requestChallenge(
    allowedBy: { otp: string; uuid: string } | { grant: string },
  ): Promise<PasskeyCreationDto> {
    const at = Date.now()
    const { data } = await managePasskeyApi.creationOptions(allowedBy)
    this.ready = { challenge: data, at }
    return data
  }

  private takeReady(grant: string): PasskeyCreationDto | null {
    const { ready } = this
    const usable = ready?.challenge.grant === grant && Date.now() - ready.at < CHALLENGE_FRESH_MS
    return usable ? ready.challenge : null
  }
}

const toCode = ({ email, uuid }: PinCode): PinCode => ({ email, uuid })

async function mapped<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw new AuthFailure(toManagePasskeyError(error))
  }
}
