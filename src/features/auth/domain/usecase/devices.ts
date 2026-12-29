import type { DeviceSessionRepository } from '../DeviceSessionRepository'
import type { DeviceSession } from '../model/DeviceSession'

export function listDevicesUseCase(devices: DeviceSessionRepository) {
  return (): Promise<DeviceSession[]> => devices.list()
}

export function signOutDeviceUseCase(devices: DeviceSessionRepository) {
  return (id: string): Promise<void> => devices.signOut(id)
}

export function signOutOtherDevicesUseCase(devices: DeviceSessionRepository) {
  return (): Promise<void> => devices.signOutOthers()
}
