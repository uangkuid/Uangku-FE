import { dateParts, MONTH_NAMES, toIso, addDays } from '@/core/common/date'
import type { DeviceSession } from '../domain/model/DeviceSession'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export const UNKNOWN_DEVICE = 'Unknown device'

/** `2 Dec 2026`, in the device's time. */
export function dayOf(time: number) {
  const { year, month, day } = dateParts(toIso(new Date(time)))
  return `${day} ${MONTH_NAMES[month]} ${year}`
}

/** "2 hours ago", "yesterday", and the date before that. */
export function agoOf(time: number, now: number) {
  // The server keeps it to about five minutes, and the two clocks need not agree.
  const age = now - time
  if (age < 5 * MINUTE) return 'just now'
  if (age < HOUR) return `${Math.floor(age / MINUTE)} minutes ago`
  if (age < 24 * HOUR) {
    const hours = Math.floor(age / HOUR)
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  }
  const date = toIso(new Date(time))
  if (date === addDays(toIso(new Date(now)), -1)) return 'yesterday'
  return dayOf(time)
}

/** The line under a device's name. */
export function deviceActivity(device: DeviceSession, now: number): string {
  if (device.current) {
    return device.signedInAt === null
      ? 'Active now'
      : `Active now · Signed in ${dayOf(device.signedInAt)}`
  }
  if (device.lastActiveAt !== null) return `Last active ${agoOf(device.lastActiveAt, now)}`
  return device.signedInAt === null ? '' : `Signed in ${dayOf(device.signedInAt)}`
}
