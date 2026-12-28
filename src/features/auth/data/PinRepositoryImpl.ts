import { ApiError } from '@/core/network/ApiError'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../domain/model/AuthError'
import type { NewPin, PinCode, PinEnableResult, PinRemoval } from '../domain/model/Pin'
import type { OfflineAccessRepository } from '../domain/OfflineAccessRepository'
import type { PinRepository } from '../domain/PinRepository'
import { OfflineVault } from './local/OfflineVault'
import {
  PIN_ALREADY_DISABLED,
  PIN_ALREADY_ENABLED,
  PIN_SESSION_EXISTS,
  toPinError,
} from './remote/mappers'
import { pinApi } from './remote/pinApi'

const answered = (error: unknown, message: string) =>
  error instanceof ApiError && error.message === message

export class PinRepositoryImpl implements PinRepository {
  private requesting: { userId: string | undefined; code: Promise<PinCode> } | null = null

  constructor(
    private readonly offline: Pick<OfflineAccessRepository, 'recordContact'> = new OfflineVault(),
  ) {}

  /**
   * One request at a time per user: a new code voids the one before it, so a sheet closed while
   * sending must not leave a request behind that overtakes the next sheet's.
   */
  requestCode(): Promise<PinCode> {
    const userId = useSessionStore().user?.id
    if (this.requesting && this.requesting.userId === userId) return this.requesting.code
    const code = this.sendCode().finally(() => {
      if (this.requesting?.code === code) this.requesting = null
    })
    this.requesting = { userId, code }
    return code
  }

  private async sendCode(): Promise<PinCode> {
    try {
      await pinApi.init().catch((error: unknown) => {
        // A session opened in the last five minutes still stands: a code can be sent for it.
        if (!answered(error, PIN_SESSION_EXISTS)) throw error
      })
      const { email, uuid } = (await pinApi.sendCode()).data
      return { email, uuid }
    } catch (error) {
      throw new AuthFailure(toPinError(error))
    }
  }

  async enable({ pin, code, uuid }: NewPin): Promise<PinEnableResult> {
    const userId = useSessionStore().user?.id
    let result: PinEnableResult = 'enabled'
    try {
      await pinApi.create({ pin, pin_confirmation: pin, uuid, otp: code })
    } catch (error) {
      if (!answered(error, PIN_ALREADY_ENABLED)) throw new AuthFailure(toPinError(error))
      result = 'alreadyEnabled'
    }
    this.record(userId, true)
    return result
  }

  async disable({ pin, code, uuid }: PinRemoval): Promise<void> {
    const userId = useSessionStore().user?.id
    try {
      await pinApi.remove({ pin, uuid, otp: code })
    } catch (error) {
      // Also the answer to trying again after the answer to the first try was lost.
      if (!answered(error, PIN_ALREADY_DISABLED)) throw new AuthFailure(toPinError(error))
    }
    this.record(userId, false)
  }

  private record(userId: string | undefined, isPinEnabled: boolean) {
    const session = useSessionStore()
    // Ignored when another account signed in while the request ran.
    if (userId) session.setPinEnabled(userId, isPinEnabled)
    // In offline mode the device keeps the profile to unlock with when the server cannot be reached.
    if (session.user && session.user.id === userId) this.offline.recordContact(session.user)
  }
}
