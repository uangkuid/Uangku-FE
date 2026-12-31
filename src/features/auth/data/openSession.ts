import type { UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'
import { broadcastAuth } from '@/core/platform/authChannel'
import { useSessionStore } from '@/core/session/sessionStore'
import type { OfflineVault } from './local/OfflineVault'
import { keepProofForOffer } from './passkeyOffer'
import { userApi } from './remote/authApi'
import type { LoginDto, SaltDto, UserDto } from './remote/dto'
import { toUser } from './remote/mappers'

/**
 * The end of every sign-in, whatever opened the keys: reads the profile and hands the session to the
 * app. Call it inside the auth lock. Destroys `unlocked` when it fails. `authKey` is the proof of the
 * password, where the sign-in took one.
 */
export async function openSession(
  offline: OfflineVault,
  login: LoginDto,
  { salt, iterations }: SaltDto,
  unlocked: UnlockedSession,
  secretKey: string | null,
  authKey?: string,
): Promise<User> {
  let profile: UserDto
  try {
    profile = (await userApi.profileWith(login.token)).data
  } catch (error) {
    unlocked.destroy()
    throw error
  }

  const user = toUser(profile)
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
  if (authKey) keepProofForOffer(user.id, authKey, profile.config?.passkey_count)
  offline.keep(user, { salt, iterations, ...keys })
  broadcastAuth({ type: 'login', userId: user.id })
  return user
}
