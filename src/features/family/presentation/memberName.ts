import type { SealedName } from '../domain/model/familyMembers'

/**
 * What to call someone whose name is sealed: the name when it opened and its writer is trusted here,
 * else the fallback. A name that is not `shown` must not be trusted as typed, so it is never drawn.
 */
export function sealedNameText(name: SealedName, fallback: string): string {
  return name.state === 'shown' && name.text.trim() ? name.text : fallback
}

/** Safety numbers are 12 groups of 5 digits, written as one string. */
export function safetyNumberGroups(safetyNumber: string): string[] {
  return safetyNumber.split(/\s+/).filter(Boolean)
}
