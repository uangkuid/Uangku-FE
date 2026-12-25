import { EnvelopeContextInput } from '@uangku/core-crypto'
import { open, seal, type Owner } from '@/core/crypto/ownEnvelopes'
import type { IncomeDay } from '../domain/model/IncomeDay'

/**
 * `user_configs.start_date_month` (`docs/api-contract.md` §4.8). The plaintext is an ISO date of
 * which only the day counts; it is written in a January so that all of 1 to 31 exist. The row has
 * no revision, so the context's is always 1: an older value the server replays still opens.
 */
function context(userId: string) {
  return new EnvelopeContextInput('user_configs', userId, 'start_date_month', userId, 1)
}

export function sealIncomeDay(owner: Owner, day: number): Promise<string> {
  return seal(owner, `2000-01-${String(day).padStart(2, '0')}`, context(owner.userId))
}

export async function openIncomeDay(owner: Owner, envelope: string | null): Promise<IncomeDay> {
  if (!envelope) return { state: 'unset' }
  const date = await open(owner, envelope, context(owner.userId))
  const day = Number(/^\d{4}-\d{2}-(\d{2})$/.exec(date ?? '')?.[1])
  return day >= 1 && day <= 31 ? { state: 'set', day } : { state: 'unreadable' }
}
