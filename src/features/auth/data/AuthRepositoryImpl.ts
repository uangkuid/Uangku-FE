import { UangkuCryptoError } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import type { User } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { broadcastAuth } from '@/core/platform/authChannel'
import { withAuthLock } from '@/core/platform/authLock'
import { useSessionStore } from '@/core/session/sessionStore'
import { endsSession, refreshAccessToken } from '@/core/session/tokenRefresher'
import type { AuthRepository, Credentials } from '../domain/AuthRepository'
import { AuthFailure } from '../domain/model/AuthError'
import type { IncomeDay } from '../domain/model/IncomeDay'
import { openIncomeDay, sealIncomeDay } from './incomeDay'
import { OfflineVault, type Vault } from './local/OfflineVault'
import { authApi, userApi } from './remote/authApi'
import { toAuthError, toPhotoError, toSettingError, toUser } from './remote/mappers'

/** How long a device that can unlock by itself waits for the server to start a sign-in. */
const SIGN_IN_PATIENCE_MS = 5_000

/** Talks to the backend and keeps the session store and the keyring in step with it. */
export class AuthRepositoryImpl implements AuthRepository {
  constructor(private readonly offline = new OfflineVault()) {}

  async restoreSession(): Promise<User | null> {
    const session = useSessionStore()
    let token: string | null = null
    try {
      if ((await refreshAccessToken()) !== 'refreshed') return null
      token = session.accessToken
      const user = toUser((await userApi.profile()).data)
      // The answer may come after the user went on without it: a sign-out or another account since
      // then stands, and what is unlocked stays unlocked.
      if (!session.accessToken || (session.user && session.user.id !== user.id)) return null
      if (session.status === 'unlocked') session.unlock(user)
      else session.lock(user)
      this.offline.recordContact(user)
      return user
    } catch (error) {
      // The account is blocked. However late that comes, it ends the session it is about.
      if (token && error instanceof ApiError && error.status === 403 && endsSession(error)) {
        if (session.accessToken === token) session.clear(error.message, true)
        return null
      }
      throw new AuthFailure(toAuthError(error))
    }
  }

  async signIn(credentials: Credentials): Promise<User> {
    const session = useSessionStore()
    const vault = () => this.offline.find(credentials.email)
    const kept = vault()
    // The server has not answered since the load. Its refresh may still be running and hold the auth
    // lock, so this does not wait for it.
    if (kept && session.offline) return this.unlockOffline(kept, credentials)
    try {
      return await this.signInOnline(credentials, kept ? SIGN_IN_PATIENCE_MS : undefined)
    } catch (error) {
      // As when the server ends the session of a blocked account: it does not open here either.
      if (kept && error instanceof AuthFailure && error.error.kind === 'accountDisabled') {
        this.offline.drop(kept.user.id)
      }
      const unanswered = error instanceof AuthFailure && error.error.kind === 'unreachable'
      const again = unanswered ? vault() : null
      if (!again) throw error
      return this.unlockOffline(again, credentials)
    }
  }

  /** `docs/offline-mode-plan.md` §5.2: the same derivation as online, on what the device kept. */
  private async unlockOffline(vault: Vault, credentials: Credentials): Promise<User> {
    const { email, password, secretKey, onlineOnly } = credentials
    if (onlineOnly) throw new AuthFailure({ kind: 'secretKeyNeeded' })
    let unlocked
    try {
      const crypto = uangkuCrypto()
      const { preparation } = await crypto.prepareLogin(
        password,
        secretKey,
        vault.salt,
        vault.iterations,
      )
      unlocked = await crypto.completeLogin(
        preparation,
        vault.wrappedPrivateKey,
        vault.publicKey,
        vault.wrappedSignPrivateKey,
        vault.signPublicKey,
      )
    } catch (error) {
      const wrong = error instanceof UangkuCryptoError && error.code === 'INTEGRITY_CHECK_FAILURE'
      throw new AuthFailure(wrong ? { kind: 'wrongOffline' } : toAuthError(error))
    }
    // The server may have ended the session meanwhile, or another tab signed out.
    if (this.offline.find(email)?.user.id !== vault.user.id) {
      unlocked.destroy()
      throw new AuthFailure({ kind: 'unreachable' })
    }
    keyring.set(unlocked, vault.user.id, secretKey, vault)
    useSessionStore().unlock(vault.user)
    return vault.user
  }

  /** `docs/api-contract.md` §5.2, inside the auth lock so no refresh runs in between. */
  private signInOnline(
    { email, password, secretKey }: Credentials,
    patience?: number,
  ): Promise<User> {
    return withAuthLock(async () => {
      try {
        const crypto = uangkuCrypto()
        const { salt, iterations } = (await authApi.salt(email, patience)).data
        const { authKey, preparation } = await crypto.prepareLogin(
          password,
          secretKey,
          salt,
          iterations,
        )

        let login
        try {
          login = (await authApi.login(email, authKey)).data
        } catch (error) {
          preparation.destroy()
          throw error
        }

        // completeLogin destroys the preparation whether it succeeds or not. It also proves that both
        // public keys of the answer match the private keys it unwrapped (KEY_MISMATCH otherwise), so
        // the session's own public keys are safe to seal to and verify with.
        const unlocked = await crypto.completeLogin(
          preparation,
          login.wrapped_private_key,
          login.public_key,
          login.wrapped_sign_private_key,
          login.sign_public_key,
        )
        let user: User
        try {
          user = toUser((await userApi.profileWith(login.token)).data)
        } catch (error) {
          unlocked.destroy()
          throw error
        }

        const session = useSessionStore()
        const keys = {
          publicKey: login.public_key,
          wrappedPrivateKey: login.wrapped_private_key,
          signPublicKey: login.sign_public_key,
          wrappedSignPrivateKey: login.wrapped_sign_private_key,
        }
        keyring.set(unlocked, user.id, secretKey, keys)
        session.setAccessToken(login.token)
        session.unlock(user)
        this.offline.keep(user, { salt, iterations, ...keys })
        broadcastAuth({ type: 'login', userId: user.id })
        return user
      } catch (error) {
        throw new AuthFailure(toAuthError(error))
      }
    })
  }

  secretKey(): string | null {
    return keyring.secretKey
  }

  /** `docs/api-contract.md` §4.8. */
  async updateAvatar(photo: Blob): Promise<string> {
    const session = useSessionStore()
    const userId = session.user?.id
    try {
      const { avatar } = (await userApi.uploadAvatar(photo)).data
      // Ignored when another account signed in while the upload ran.
      if (userId) session.setAvatar(userId, avatar)
      return avatar
    } catch (error) {
      throw new AuthFailure(toPhotoError(error))
    }
  }

  /** `docs/api-contract.md` §4.8. */
  async updateName(name: string): Promise<void> {
    const session = useSessionStore()
    const userId = session.user?.id
    try {
      await userApi.updateName(name)
      // Ignored when another account signed in while the request ran.
      if (userId) session.setName(userId, name)
    } catch (error) {
      throw new AuthFailure(toSettingError(error))
    }
  }

  /** `docs/api-contract.md` §4.8. */
  async readIncomeDay(): Promise<IncomeDay> {
    try {
      const owner = currentOwner()
      const profile = (await userApi.profile()).data
      // Another account may have signed in while the request ran.
      checkOwner(owner)
      return await openIncomeDay(owner, profile.config?.start_date_month ?? null)
    } catch (error) {
      throw new AuthFailure(toAuthError(error))
    }
  }

  /** `docs/api-contract.md` §4.8. */
  async updateIncomeDay(day: number): Promise<void> {
    try {
      const owner = currentOwner()
      const envelope = await sealIncomeDay(owner, day)
      checkOwner(owner)
      await userApi.updateDate(envelope)
    } catch (error) {
      throw new AuthFailure(toSettingError(error))
    }
  }

  /** `docs/api-contract.md` §2.5. */
  async signOut(): Promise<void> {
    const session = useSessionStore()
    const departing = session.user?.id
    const logout = () =>
      withAuthLock(async () => {
        if (!session.accessToken) throw new ApiError(401, 'Unauthenticated.')
        await authApi.logout(session.accessToken)
      })

    try {
      await logout()
    } catch (error) {
      if (!(error instanceof ApiError)) throw new AuthFailure(toAuthError(error))

      if (error.status === 403) {
        // The cookie belongs to another account, signed in from another tab: leave that one alone.
        // Or this one is blocked.
        if (departing) this.offline.drop(departing)
        session.clear()
        return
      }
      if (error.status !== 401) throw new AuthFailure(toAuthError(error))

      // The access token expired. Refresh outside the lock (it takes the lock itself), then retry
      // once. A refresh that also fails with 401 means the session is gone already.
      try {
        const result = await refreshAccessToken()
        // As above: this tab let go of its user, and the other account stays signed in.
        if (result === 'otherAccount') {
          if (departing) this.offline.drop(departing)
          return
        }
        if (result === 'refreshed') await logout()
      } catch (retryError) {
        if (!(retryError instanceof ApiError) || retryError.status !== 401) {
          throw new AuthFailure(toAuthError(retryError))
        }
      }
    }

    this.offline.drop()
    session.clear()
    broadcastAuth({ type: 'logout' })
  }
}
