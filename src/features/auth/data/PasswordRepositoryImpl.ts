import { UangkuCryptoError, type UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { broadcastAuth } from '@/core/platform/authChannel'
import { useSessionStore } from '@/core/session/sessionStore'
import type { OfflineAccessRepository } from '../domain/OfflineAccessRepository'
import type { PasswordRepository } from '../domain/PasswordRepository'
import { AuthFailure } from '../domain/model/AuthError'
import type { PasswordChange } from '../domain/model/Password'
import type { PinCode } from '../domain/model/Pin'
import { OfflineVault } from './local/OfflineVault'
import { authApi } from './remote/authApi'
import { toAuthError, toPasswordError } from './remote/mappers'
import { passwordApi } from './remote/passwordApi'

export const PASSWORD_CHANGED_NOTICE = 'Password changed. Sign in again.'

/** `docs/api-contract.md` §4.5. */
export class PasswordRepositoryImpl implements PasswordRepository {
  /**
   * The new salt of a change that got no answer while the account's could not be read either. It is
   * the only way left to tell whether it was made, and it is about that unlock only: after a later
   * sign-in the account may well have it.
   */
  private unsettled: { unlocked: UnlockedSession; salt: string } | null = null

  constructor(
    private readonly offline: Pick<OfflineAccessRepository, 'drop'> = new OfflineVault(),
  ) {}

  async check(password: string, typedSecretKey: string | null = null): Promise<string | null> {
    try {
      const { email, owner, secretKey, keys } = this.current(typedSecretKey)
      const crypto = uangkuCrypto()
      const { salt, iterations } = (await authApi.salt(email)).data
      if (this.settle(owner, salt)) return null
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

  async change({
    currentProof,
    newPassword,
    secretKey: typedSecretKey,
    code,
    uuid,
  }: PasswordChange): Promise<void> {
    const session = useSessionStore()
    let email: string
    let userId: string
    let salt: string
    try {
      const current = this.current(typedSecretKey)
      const { owner, secretKey } = current
      email = current.email
      userId = owner.userId
      // An earlier try is settled before another one is made, which would have another salt.
      if (this.unsettled?.unlocked === owner.session) {
        if (this.settle(owner, (await authApi.salt(email)).data.salt)) return
      }
      const crypto = uangkuCrypto()
      const next = await crypto.changeCredentials(
        owner.session,
        newPassword,
        secretKey,
        crypto.defaultKdfIterations,
      )
      // The server ends this session with the change, so the new keys are never used here.
      if (next.session !== owner.session) next.session.destroy()
      checkOwner(owner)
      salt = next.saltBase64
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
        if (!(await this.tookEffect(error, email, salt, owner.session))) throw error
      }
    } catch (error) {
      throw new AuthFailure(toPasswordError(error))
    }
    this.end(session, userId)
  }

  /**
   * Whether a change that got no clear answer was made all the same: the account then has the new
   * salt. Telling the user it failed would leave them typing a password that no longer works. A 409
   * counts too: the backend answers it for any failure, also one after the change was stored. It
   * stores the salt in the transaction that ends every session and PIN enrolment.
   */
  private async tookEffect(
    error: unknown,
    email: string,
    salt: string,
    unlocked: UnlockedSession,
  ): Promise<boolean> {
    const unclear =
      error instanceof ApiError &&
      (error.status === 0 || error.status === 401 || error.status === 409 || error.status >= 500)
    if (!unclear) return false
    try {
      return (await authApi.salt(email)).data.salt === salt
    } catch {
      this.unsettled = { unlocked, salt }
      return false
    }
  }

  /** Signs out if the unsettled try did change the password, which `accountSalt` then shows. */
  private settle(
    owner: { userId: string; session: UnlockedSession },
    accountSalt: string,
  ): boolean {
    const { unsettled } = this
    if (unsettled?.unlocked !== owner.session || unsettled.salt !== accountSalt) return false
    this.end(useSessionStore(), owner.userId)
    return true
  }

  /**
   * Signs this device out without a logout request: the server has ended every session. What was
   * recorded and not synced yet stays, since the keys it is sealed to do not change.
   */
  private end(session: ReturnType<typeof useSessionStore>, userId: string) {
    // What it keeps opens with the old password only.
    this.offline.drop(userId)
    // Another account may have signed in while the request ran: that one stays.
    if (session.user && session.user.id !== userId) return
    session.clear()
    session.confirm(PASSWORD_CHANGED_NOTICE)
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
