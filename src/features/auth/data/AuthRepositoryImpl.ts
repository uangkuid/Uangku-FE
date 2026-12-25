import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import type { User } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { broadcastAuth } from '@/core/platform/authChannel'
import { withAuthLock } from '@/core/platform/authLock'
import { useSessionStore } from '@/core/session/sessionStore'
import { refreshAccessToken } from '@/core/session/tokenRefresher'
import type { AuthRepository, Credentials } from '../domain/AuthRepository'
import { AuthFailure } from '../domain/model/AuthError'
import type { IncomeDay } from '../domain/model/IncomeDay'
import { openIncomeDay, sealIncomeDay } from './incomeDay'
import { authApi, userApi } from './remote/authApi'
import { toAuthError, toPhotoError, toSettingError, toUser } from './remote/mappers'

/** Talks to the backend and keeps the session store and the keyring in step with it. */
export class AuthRepositoryImpl implements AuthRepository {
  async restoreSession(): Promise<User | null> {
    try {
      if ((await refreshAccessToken()) !== 'refreshed') return null
      const user = toUser((await userApi.profile()).data)
      useSessionStore().lock(user)
      return user
    } catch (error) {
      throw new AuthFailure(toAuthError(error))
    }
  }

  /** `docs/api-contract.md` §5.2, inside the auth lock so no refresh runs in between. */
  signIn({ email, password, secretKey }: Credentials): Promise<User> {
    return withAuthLock(async () => {
      try {
        const crypto = uangkuCrypto()
        const { salt, iterations } = (await authApi.salt(email)).data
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
        keyring.set(unlocked, user.id)
        session.setAccessToken(login.token)
        session.unlock(user)
        broadcastAuth({ type: 'login', userId: user.id })
        return user
      } catch (error) {
        throw new AuthFailure(toAuthError(error))
      }
    })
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
        session.clear()
        return
      }
      if (error.status !== 401) throw new AuthFailure(toAuthError(error))

      // The access token expired. Refresh outside the lock (it takes the lock itself), then retry
      // once. A refresh that also fails with 401 means the session is gone already.
      try {
        const result = await refreshAccessToken()
        // As above: this tab let go of its user, and the other account stays signed in.
        if (result === 'otherAccount') return
        if (result === 'refreshed') await logout()
      } catch (retryError) {
        if (!(retryError instanceof ApiError) || retryError.status !== 401) {
          throw new AuthFailure(toAuthError(retryError))
        }
      }
    }

    session.clear()
    broadcastAuth({ type: 'logout' })
  }
}
