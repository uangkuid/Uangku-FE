import { parseRupiah } from '@/core/common/rupiah'
import type { UserWallet } from '../../domain/model/UserWallet'
import type { WalletDeletion } from '../../domain/model/WalletDeletion'
import type { WalletDto } from './dto'

/** A backend without the feature sends neither field. */
export function toWalletDeletion(dto: WalletDto): WalletDeletion {
  return {
    canRequestDelete: dto.can_request_delete === true,
    deleteRequested: dto.delete_requested === true,
  }
}

export function toUserWallet(
  dto: WalletDto,
  name: string | null,
  balance: string | null,
  startingBalance: string | null,
  unverified = false,
): UserWallet {
  return {
    id: dto.id,
    name,
    balance: parseRupiah(balance),
    startingBalance: parseRupiah(startingBalance),
    family: dto.type === 'family',
    canManage: dto.type !== 'family' || dto.role === 'Admin',
    unverified,
    sleeping: dto.status === 'inactive',
    ...toWalletDeletion(dto),
    createdAt: dto.created_at,
  }
}
