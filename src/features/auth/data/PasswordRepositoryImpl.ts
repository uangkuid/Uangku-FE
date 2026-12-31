import { UangkuCryptoError, type UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { broadcastAuth } from '@/core/platform/authChannel'
import { useSessionStore } from '@/core/session/sessionStore'
import type { SecretKeyRepository } from '../domain/AuthRepository'
import type { OfflineAccessRepository } from '../domain/OfflineAccessRepository'
import type { PasswordRepository } from '../domain/PasswordRepository'
import { AuthFailure } from '../domain/model/AuthError'
import type { PasswordChange, SecretKeyChange } from '../domain/model/Password'
import type { PinCode } from '../domain/model/Pin'
import { OfflineVault } from './local/OfflineVault'
import { SecretKeyStorage } from './local/SecretKeyStorage'
import { authApi } from './remote/authApi'
import { toAuthError, toPasswordError } from './remote/mappers'
import { passwordApi } from './remote/passwordApi'

export const PASSWORD_CHANGED_NOTICE = 'Password changed. Sign in again.'
export const SECRET_KEY_CHANGED_NOTICE = 'Secret Key changed. Sign in again.'

type Changed = 'password' | 'secretKey'
const NOTICES: Record<Changed, string> = {
  password: PASSWORD_CHANGED_NOTICE,
  secretKey: SECRET_KEY_CHANGED_NOTICE,
}

/** What the account's keys are wrapped under next. */
interface Rewrap {
  changed: Changed
  currentProof: string
  password: string
  /** Null keeps the current one. */
  newSecretKey: string | null
  typedSecretKey: string | null
  code: string
  uuid: string
}

/** `docs/api-contract.md` §4.5. */
export class PasswordRepositoryImpl implements PasswordRepository {
  /**
   * The new salt of a change that got no answer while the account's could not be read either. It is
   * the only way left to tell whether it was made, and it is about that unlock only: after a later
   * sign-in the account may well have it.
   */
  private unsettled: { unlocked: UnlockedSession; salt: string; changed: Changed } | null = null

  constructor(
    private readonly offline: Pick<OfflineAccessRepository, 'drop'> = new OfflineVault(),
    private readonly secretKeys: Pick<SecretKeyRepository, 'forget'> = new SecretKeyStorage(),
  ) {}

  async check(password: string, typedSecretKey: string | null = null): Promise<string | null> {
    try {
      const { email, owner, secretKey, keys } = this.current(typedSecretKey)
      const crypto = uangkuCrypto()
      const { salt, iterations } = (await authApi.salt(email)).data
      if (await this.settle(owner, email, salt)) return null
      const { authKey, preparation } = await crypto.prepareLogin(
        password,
        secretKey,
        salt,
        iterations,
      )
      // It opens the wrapped private keys only under the right password, like unlocking offline.
      const opened = await crypto.completeLogin(
        preparation,
        keys.wrappedPrivateKey,
        keys.publicKey,
        keys.wrappedSignPrivateKey,
        keys.signPublicKey,
      )
      opened.destroy()
      checkOwner(owner)
      return authKey
    } catch (error) {
      const wrong = error instanceof UangkuCryptoError && error.code === 'INTEGRITY_CHECK_FAILURE'
      throw new AuthFailure(wrong ? { kind: 'wrongPassword' } : toAuthError(error))
    }
  }

  async requestCode(): Promise<PinCode> {
    try {
      // Each time: the session it opens lasts five minutes, as long as a code.
      await passwordApi.init()
      const { email, uuid } = (await passwordApi.sendCode()).data
      return { email, uuid }
    } catch (error) {
      throw new AuthFailure(toPasswordError(error))
    }
  }

  change({
    currentProof,
    newPassword,
    secretKey = null,
    code,
    uuid,
  }: PasswordChange): Promise<void> {
    return this.rewrap({
      changed: 'password',
      currentProof,
      password: newPassword,
      newSecretKey: null,
      typedSecretKey: secretKey,
      code,
      uuid,
    })
  }

  async createSecretKey(): Promise<string> {
    try {
      return await uangkuCrypto().generateSecretKey()
    } catch (error) {
      throw new AuthFailure(toAuthError(error))
    }
  }

  changeSecretKey({
    currentProof,
    password,
    secretKey = null,
    newSecretKey,
    code,
    uuid,
  }: SecretKeyChange): Promise<void> {
    return this.rewrap({
      changed: 'secretKey',
      currentProof,
      password,
      newSecretKey,
      typedSecretKey: secretKey,
      code,
      uuid,
    })
  }

  private async rewrap({
    changed,
    currentProof,
    password,
    newSecretKey,
    typedSecretKey,
    code,
    uuid,
  }: Rewrap): Promise<void> {
    let email: string
    let userId: string
    try {
      const current = this.current(typedSecretKey)
      const { owner } = current
      email = current.email
      userId = owner.userId
      // An earlier try is settled before another one is made, which would have another salt.
      if (this.unsettled?.unlocked === owner.session) {
        let accountSalt: string
        try {
          accountSalt = (await authApi.salt(email)).data.salt
        } catch (error) {
          if (this.unsettled.changed !== 'secretKey') throw error
          throw new AuthFailure({ kind: 'changeUnconfirmed' })
        }
        if (await this.settle(owner, email, accountSalt)) return
      }
      const crypto = uangkuCrypto()
      const next = await crypto.changeCredentials(
        owner.session,
        password,
        newSecretKey ?? current.secretKey,
        crypto.defaultKdfIterations,
      )
      // The server ends this session with the change, so the new keys are never used here.
      if (next.session !== owner.session) next.session.destroy()
      checkOwner(owner)
      const salt = next.saltBase64
      try {
        await passwordApi.change({
          old_auth_key: currentProof,
          new_salt: salt,
          new_iterations: next.iterations,
          new_auth_key: next.authKey,
          new_wrapped_private_key: next.wrappedPrivateKeyBase64,
          new_wrapped_sign_private_key: next.wrappedSignPrivateKeyBase64,
          otp: code,
          uuid,
        })
      } catch (error) {
        const outcome = await this.outcome(error, email, salt, owner.session, changed)
        if (outcome === 'unknown' && changed === 'secretKey') {
          await this.secretKeys.forget(email)
          throw new AuthFailure({ kind: 'changeUnconfirmed' })
        }
        if (outcome !== 'made') throw error
      }
    } catch (error) {
      if (error instanceof AuthFailure) throw error
      throw new AuthFailure(toPasswordError(error))
    }
    await this.end(userId, email, changed)
  }

  /**
   * Whether a change that got no clear answer was made all the same: the account then has the new
   * salt. Telling the user it failed would leave them typing credentials that no longer work. A 409
   * counts too: the backend answers it for any failure, also one after the change was stored. It
   * stores the salt in the transaction that ends every session and PIN enrolment.
   */
  private async outcome(
    error: unknown,
    email: string,
    salt: string,
    unlocked: UnlockedSession,
    changed: Changed,
  ): Promise<'made' | 'notMade' | 'unknown'> {
    const unclear =
      error instanceof ApiError &&
      (error.status === 0 || error.status === 401 || error.status === 409 || error.status >= 500)
    if (!unclear) return 'notMade'
    try {
      return (await authApi.salt(email)).data.salt === salt ? 'made' : 'notMade'
    } catch {
      this.unsettled = { unlocked, salt, changed }
      return 'unknown'
    }
  }

  /** Signs out if the unsettled try did change the credentials, which `accountSalt` then shows. */
  private async settle(
    owner: { userId: string; session: UnlockedSession },
    email: string,
    accountSalt: string,
  ): Promise<boolean> {
    const { unsettled } = this
    if (unsettled?.unlocked !== owner.session || unsettled.salt !== accountSalt) return false
    await this.end(owner.userId, email, unsettled.changed)
    return true
  }

  /**
   * Signs this device out without a logout request: the server has ended every session. What was
   * recorded and not synced yet stays, since the keys it is sealed to do not change.
   */
  private async end(userId: string, email: string, changed: Changed) {
    // What it keeps opens with the old credentials only.
    this.offline.drop(userId)
    // Gone before the login screen looks for it.
    if (changed === 'secretKey') await this.secretKeys.forget(email)
    const session = useSessionStore()
    // Another account may have signed in while the request ran: that one stays.
    if (session.user && session.user.id !== userId) return
    session.clear()
    session.confirm(NOTICES[changed])
    broadcastAuth({ type: 'logout' })
  }

  /** What the signed-in user was unlocked with, and the typed Secret Key if that was a passkey. */
  private current(typedSecretKey: string | null = null) {
    const email = useSessionStore().user?.email
    const owner = currentOwner()
    const { wrappedKeys } = keyring
    const secretKey = keyring.secretKey ?? typedSecretKey
    if (!email || !wrappedKeys || !secretKey) throw new Error('The keys are locked')
    return { email, owner, secretKey, keys: wrappedKeys }
  }
}
