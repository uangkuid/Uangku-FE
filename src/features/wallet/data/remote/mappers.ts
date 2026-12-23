import { parseRupiah } from '@/core/common/rupiah'
import type { UserWallet } from '../../domain/model/UserWallet'
import type { WalletDto } from './dto'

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
