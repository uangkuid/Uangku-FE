import { keyring } from '@/core/crypto/keyring'
import { checkOwner, currentOwner } from '@/core/crypto/ownEnvelopes'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import type { User } from '@/core/model'
import { safeStorage } from '@/core/platform/safeStorage'
import { useSessionStore } from '@/core/session/sessionStore'
import type { SecretKeyRepository } from '../domain/AuthRepository'
import { AuthFailure } from '../domain/model/AuthError'
import type { PinUnlockRepository } from '../domain/PinUnlockRepository'
import { type Enrolment, PIN_OFFER_STORAGE_KEY, PinUnlockStorage } from './local/PinUnlockStorage'
import { toPinUnlockError } from './remote/mappers'
import { pinApi } from './remote/pinApi'

/** How long "Not now" lasts, unless the user signs out before. */
export const OFFER_PAUSE_MS = 30 * 24 * 60 * 60 * 1000

export class PinUnlockRepositoryImpl implements PinUnlockRepository {
  constructor(
    private readonly secretKeys: SecretKeyRepository,
    private readonly storage = new PinUnlockStorage(),
  ) {}

  canUnlock(): boolean {
    const session = useSessionStore()
    return session.status === 'locked' && !session.offline && this.isEnrolled()
  }

  canEnrol(): boolean {
    const session = useSessionStore()
    const user = session.user
    return (
      session.status === 'unlocked' &&
      !session.offline &&
      user !== null &&
      user.isPinEnabled &&
      // A session opened with a passkey does not hold what the PIN would seal.
      keyring.session?.canSealPin === true &&
      this.secretKeys.has(user.email)
    )
  }

  isEnrolled(): boolean {
    const user = useSessionStore().user
    return user !== null && this.enrolmentOf(user) !== null
  }

  async unlock(pin: string): Promise<User> {
    const session = useSessionStore()
    const user = session.user
    const enrolment = user && this.enrolmentOf(user)
    if (!enrolment) throw new AuthFailure({ kind: 'pinUnlockGone' })

    // Both are read before the server is asked, so that what is broken here costs no guess.
    const sealed = await this.storage.open(enrolment.deviceId)
    const secretKey = sealed && (await this.secretKeys.find(user.email))
    if (!sealed || !secretKey) {
      this.end(enrolment)
      throw new AuthFailure({ kind: 'pinUnlockGone' })
    }

    let unlocked
    let keys
    try {
      const answer = (await pinApi.unlock(enrolment.deviceId, pin)).data
      // It proves the public keys of the answer like `completeLogin` does.
      unlocked = await uangkuCrypto().openPinUnlock(
        sealed,
        pin,
        answer.secret,
        answer.wrapped_private_key,
        answer.public_key,
        answer.wrapped_sign_private_key,
        answer.sign_public_key,
      )
      keys = {
        publicKey: answer.public_key,
        wrappedPrivateKey: answer.wrapped_private_key,
        signPublicKey: answer.sign_public_key,
        wrappedSignPrivateKey: answer.wrapped_sign_private_key,
      }
    } catch (error) {
      const reason = toPinUnlockError(error)
      if (reason.kind === 'pinBlocked' || reason.kind === 'pinUnlockGone') this.end(enrolment)
      throw new AuthFailure(reason)
    }
    // The session may have ended or changed hands meanwhile, e.g. from another tab.
    if (session.status !== 'locked' || session.user?.id !== user.id) {
      unlocked.destroy()
      throw new AuthFailure({ kind: 'unexpected' })
    }
    keyring.set(unlocked, user.id, secretKey, keys)
    session.unlock(session.user)
    return session.user
  }

  async enrol(pin: string): Promise<void> {
    const user = useSessionStore().user
    let deviceId: string | null = null
    try {
      const owner = currentOwner()
      if (user?.id !== owner.userId) throw new Error('The keys are not of this session')
      const previous = this.storage.find()
      const device = (await pinApi.addDevice(pin)).data
      checkOwner(owner)
      deviceId = device.id
      const sealed = await uangkuCrypto().sealPinUnlock(owner.session, pin, device.secret)
      checkOwner(owner)
      await this.storage.keep(
        {
          userId: user.id,
          email: user.email,
          deviceId,
          expiresAt: Date.parse(device.expires_at),
        },
        sealed,
      )
      if (previous?.userId === user.id) this.removeFromServer(previous.deviceId)
    } catch (error) {
      if (deviceId && useSessionStore().user?.id === user?.id) this.removeFromServer(deviceId)
      throw new AuthFailure(toPinUnlockError(error))
    }
  }

  declineOffer(): void {
    const userId = useSessionStore().user?.id
    if (!userId) return
    const until = Date.now() + OFFER_PAUSE_MS
    safeStorage.set(PIN_OFFER_STORAGE_KEY, JSON.stringify({ userId, until }))
  }

  isOfferDeclined(): boolean {
    try {
      const pause = JSON.parse(safeStorage.get(PIN_OFFER_STORAGE_KEY) ?? 'null') as {
        userId?: unknown
        until?: unknown
      } | null
      return (
        pause?.userId === useSessionStore().user?.id &&
        typeof pause?.until === 'number' &&
        Date.now() < pause.until
      )
    } catch {
      return false
    }
  }

  async revoke(): Promise<() => Promise<void>> {
    const userId = useSessionStore().user?.id
    const enrolment = this.storage.find()
    const own = enrolment?.userId === userId ? enrolment : null
    if (own) {
      await pinApi.removeDevice(own.deviceId).then(
        () => this.storage.drop(own.deviceId),
        // Kept until the sign-out works. The server forgets the device by itself in time.
        () => undefined,
      )
    }
    return async () => {
      if (own) await this.storage.drop(own.deviceId)
      safeStorage.remove(PIN_OFFER_STORAGE_KEY)
    }
  }

  prepareForget(): () => Promise<void> {
    const userId = useSessionStore().user?.id
    const enrolment = this.storage.find()
    const own = enrolment?.userId === userId ? enrolment : null
    return async () => {
      // A device that cannot forget it keeps a seal the server no longer opens.
      if (own) await this.storage.drop(own.deviceId).catch(() => undefined)
      safeStorage.remove(PIN_OFFER_STORAGE_KEY)
    }
  }

  async dropUntrusted(): Promise<void> {
    const enrolment = this.storage.find()
    if (!enrolment || this.secretKeys.has(enrolment.email)) return
    if (enrolment.userId === useSessionStore().user?.id) this.removeFromServer(enrolment.deviceId)
    await this.storage.drop(enrolment.deviceId)
  }

  private enrolmentOf(user: User): Enrolment | null {
    const enrolment = this.storage.find()
    const usable =
      enrolment?.userId === user.id &&
      user.isPinEnabled &&
      Date.now() < enrolment.expiresAt &&
      this.secretKeys.has(user.email)
    return usable ? enrolment : null
  }

  /** It can never unlock again. */
  private end({ deviceId }: Enrolment) {
    void this.storage.drop(deviceId)
    this.removeFromServer(deviceId)
  }

  /** Best effort, in the background: the server drops it after 30 days anyway. */
  private removeFromServer(deviceId: string) {
    void pinApi.removeDevice(deviceId).catch(() => undefined)
  }
}
