import type { UserWallet } from '../../domain/model/UserWallet'
import type { WalletDto } from './dto'

/**
 * An amount as the apps seal it: whole rupiah written as an integer, `-` for a negative one
 * (`docs/api-contract.md` §3.3). Anything else, or a number too big to be exact, reads as null.
 */
export function parseRupiah(plaintext: string | null): number | null {
  if (plaintext === null || !/^-?\d+$/.test(plaintext)) return null
  const amount = Number(plaintext)
  return Number.isSafeInteger(amount) ? amount : null
}

export function toUserWallet(
  dto: WalletDto,
  name: string | null,
  balance: string | null,
  unverified = false,
): UserWallet {
  return {
    id: dto.id,
    name,
    balance: parseRupiah(balance),
    family: dto.type === 'family',
    canManage: dto.type !== 'family' || dto.role === 'Admin',
    unverified,
    sleeping: dto.status === 'inactive',
    createdAt: dto.created_at,
  }
}
