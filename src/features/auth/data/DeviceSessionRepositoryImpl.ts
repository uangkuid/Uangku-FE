import type { DeviceSessionRepository } from '../domain/DeviceSessionRepository'
import { AuthFailure } from '../domain/model/AuthError'
import type { DeviceSession } from '../domain/model/DeviceSession'
import { toDeviceSession, toSettingError } from './remote/mappers'
import { sessionApi } from './remote/sessionApi'

/** `docs/api-contract.md` §4.4. */
export class DeviceSessionRepositoryImpl implements DeviceSessionRepository {
  async list(): Promise<DeviceSession[]> {
    return this.ask(async () => (await sessionApi.list()).data.map(toDeviceSession))
  }

  async signOut(id: string): Promise<void> {
    await this.ask(() => sessionApi.signOut(id))
  }

  async signOutOthers(): Promise<void> {
    await this.ask(() => sessionApi.signOutOthers())
  }

  private async ask<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request()
    } catch (error) {
      // A 400 here is not about signing in.
      throw new AuthFailure(toSettingError(error))
    }
  }
}
