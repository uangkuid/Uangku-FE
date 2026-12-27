import { ApiError } from '@/core/network/ApiError'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../domain/model/AuthError'
import type { NewPin, PinCode, PinEnableResult } from '../domain/model/Pin'
import type { PinRepository } from '../domain/PinRepository'
import { PIN_ALREADY_ENABLED, PIN_SESSION_EXISTS, toPinError } from './remote/mappers'
import { pinApi } from './remote/pinApi'

const answered = (error: unknown, message: string) =>
  error instanceof ApiError && error.message === message

export class PinRepositoryImpl implements PinRepository {
  async requestCode(): Promise<PinCode> {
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
    const session = useSessionStore()
    const userId = session.user?.id
    let result: PinEnableResult = 'enabled'
    try {
      await pinApi.create({ pin, pin_confirmation: pin, uuid, otp: code })
    } catch (error) {
      if (!answered(error, PIN_ALREADY_ENABLED)) throw new AuthFailure(toPinError(error))
      result = 'alreadyEnabled'
    }
    // Ignored when another account signed in while the request ran.
    if (userId) session.setPinEnabled(userId, true)
    return result
  }
}
