import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'

export function userWallet(
  id: string,
  name: string | null,
  balance: number | null,
  flags: { family?: boolean; sleeping?: boolean } = {},
): UserWallet {
  const { family = false, sleeping = false } = flags
  return {
    id,
    name,
    balance,
    startingBalance: 0,
    family,
    sleeping,
    canManage: true,
    unverified: false,
    canRequestDelete: false,
    deleteRequested: false,
    createdAt: '2026-11-29T23:30:36+07:00',
  }
}

/** The wallets a fake `walletUseCases.getWallets` answers with, oldest first. */
export const WALLETS: UserWallet[] = [
  userWallet('w-cash', 'Cash', 1_250_000),
  userWallet('w-permata', 'Bank Permata', 4_500_000),
  userWallet('w-family', 'Family Cash', 2_000_000, { family: true }),
  userWallet('w-gopay', 'Gopay', 250_000, { sleeping: true }),
]
