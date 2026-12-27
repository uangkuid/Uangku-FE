import type { RegistrationResult } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import type { User } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { broadcastAuth } from '@/core/platform/authChannel'
import { withAuthLock } from '@/core/platform/authLock'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../domain/model/AuthError'
import type {
  CodeTicket,
  NewAccount,
  RegistrationRepository,
} from '../domain/RegistrationRepository'
import { OfflineVault, type VaultKeys } from './local/OfflineVault'
import { authApi } from './remote/authApi'
import type { RegisterDto, RegisterRequestDto } from './remote/dto'
import { EMAIL_TAKEN, SIGN_UP_EXPIRED, toAuthError, toRegistrationError } from './remote/mappers'

export class RegistrationRepositoryImpl implements RegistrationRepository {
  /** The keys of the account being created. They hold secrets, so they never leave this object. */
  private keys: RegistrationResult | null = null
  /** The account just made, for `trustDevice`. Nothing in it is secret. */
  private made: { user: User; keys: VaultKeys; contactedAt: number } | null = null
  /** A create request got no answer, so the account may exist already. */
  private unanswered = false
  /** Bumped by `discard`, so that a key generation it overtook is thrown away. */
  private generation = 0

  constructor(private readonly offline = new OfflineVault()) {}

  async reserveEmail(email: string): Promise<CodeTicket | null> {
    try {
      await authApi.preRegister(email)
      return null
    } catch (error) {
      if (!hasMessage(error, EMAIL_TAKEN)) throw new AuthFailure(toRegistrationError(error))
    }
    // The server also says "taken" while a sign-up session of the last 5 minutes is pending. Only
    // such a session can be sent a code, so sending one tells the two apart.
    try {
      return await this.requestCode(email)
    } catch (error) {
      const taken = hasMessage(error, SIGN_UP_EXPIRED)
      throw new AuthFailure(taken ? { kind: 'emailTaken' } : toRegistrationError(error))
    }
  }

  async sendCode(email: string): Promise<CodeTicket> {
    try {
      return await this.requestCode(email)
    } catch (error) {
      if (!hasMessage(error, SIGN_UP_EXPIRED)) throw new AuthFailure(toRegistrationError(error))
    }
    const sent = await this.reserveEmail(email)
    if (sent) return sent
    try {
      return await this.requestCode(email)
    } catch (error) {
      throw new AuthFailure(toRegistrationError(error))
    }
  }

  async prepareKeys(password: string): Promise<{ secretKey: string }> {
    const generation = ++this.generation
    let next: RegistrationResult
    try {
      const crypto = uangkuCrypto()
      next = await crypto.prepareRegistration(password, null, crypto.defaultKdfIterations)
    } catch (error) {
      throw new AuthFailure(toAuthError(error))
    }
    if (generation !== this.generation) {
      next.session.destroy()
      throw new AuthFailure({ kind: 'unexpected' })
    }
    this.keys?.session.destroy()
    this.keys = next
    this.unanswered = false
    return { secretKey: next.secretKey }
  }

  /** `docs/api-contract.md` §5.1, inside the auth lock so no refresh runs in between. */
  createAccount(account: NewAccount): Promise<User> {
    return withAuthLock(async () => {
      const keys = this.keys
      if (!keys) throw new AuthFailure({ kind: 'unexpected' })

      // No first wallet here: its envelopes are signed with the user's id, which only exists once
      // the account does. The use case makes it right after (`docs/api-contract.md` §5.1).
      const body: RegisterRequestDto = {
        name: account.name,
        email: account.email,
        otp: account.code,
        uuid: account.uuid,
        salt: keys.saltBase64,
        iterations: keys.iterations,
        auth_key: keys.authKey,
        public_key: keys.publicKeyBase64,
        wrapped_private_key: keys.wrappedPrivateKeyBase64,
        sign_public_key: keys.signPublicKeyBase64,
        wrapped_sign_private_key: keys.wrappedSignPrivateKeyBase64,
      }

      let created: RegisterDto
      try {
        created = (await authApi.register(body)).data
      } catch (error) {
        created = await this.recover(error, account.email, keys.authKey)
      }

      // Everything about a brand new account is known here: asking for the profile would only add
      // a way to fail after the account exists.
      const user: User = {
        id: created.id,
        name: account.name,
        email: account.email,
        avatar: null,
        isPinEnabled: false,
        family: null,
      }
      const session = useSessionStore()
      keyring.set(keys.session, user.id, keys.secretKey)
      this.made = {
        user,
        contactedAt: Date.now(),
        keys: {
          salt: keys.saltBase64,
          iterations: keys.iterations,
          publicKey: keys.publicKeyBase64,
          wrappedPrivateKey: keys.wrappedPrivateKeyBase64,
          signPublicKey: keys.signPublicKeyBase64,
          wrappedSignPrivateKey: keys.wrappedSignPrivateKeyBase64,
        },
      }
      // The keyring owns the session now.
      this.keys = null
      session.setAccessToken(created.token)
      session.unlock(user)
      // The browser has a new account now, even if the user never gets to the Emergency Kit's choice.
      this.offline.distrust(user)
      broadcastAuth({ type: 'login', userId: user.id })
      return user
    })
  }

  trustDevice(trusted: boolean): void {
    const made = this.made
    this.made = null
    // Another account may have signed in since, from another tab.
    if (!made || useSessionStore().user?.id !== made.user.id) return
    if (!trusted) return this.offline.distrust(made.user)
    // Creating the account emptied the vault, so one that is there comes from a later sign-in to it
    // in another tab: the server was reached more recently than this knows.
    if (this.offline.find(made.user.email)) return
    this.offline.trust(made.user, made.keys, made.contactedAt)
  }

  discard(): void {
    this.generation++
    this.keys?.session.destroy()
    this.keys = null
    this.unanswered = false
  }

  private async requestCode(email: string): Promise<CodeTicket> {
    const { uuid } = (await authApi.sendRegisterCode(email)).data
    return { uuid, sentAt: Date.now() }
  }

  /**
   * After a failed create request. When the account may exist anyway (this request or an earlier
   * one got no answer), signing in with the same keys finds out; otherwise, or when that fails too,
   * the original failure is thrown.
   */
  private async recover(error: unknown, email: string, authKey: string): Promise<RegisterDto> {
    const failure = toRegistrationError(error)
    const noAnswer = error instanceof ApiError && (error.status === 0 || error.status >= 500)
    const consumed = failure.kind === 'codeExpired' || failure.kind === 'emailTaken'
    const mayExist = noAnswer || (this.unanswered && consumed)
    if (noAnswer) this.unanswered = true

    if (mayExist) {
      try {
        const { id, token } = (await authApi.login(email, authKey)).data
        return { id, token }
      } catch {
        // No such account, or still no connection.
      }
    }
    throw new AuthFailure(failure)
  }
}

function hasMessage(error: unknown, message: string) {
  return error instanceof ApiError && error.message === message
}
