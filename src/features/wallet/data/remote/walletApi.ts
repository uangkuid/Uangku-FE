import { apiRequest } from '@/core/network/apiClient'
import type { WalletDto, WalletSnapshotDto } from './dto'

/** The wallet endpoints, like a Retrofit service interface. */
export const walletApi = {
  /** Personal wallets only: with any `family_id` the backend lists every wallet (§7 B15). */
  list(page: number) {
    return apiRequest<WalletDto[]>(`/wallet?page=${page}`)
  },

  /** The last snapshot, or null while the wallet has no transaction. */
  snapshot(walletId: string) {
    return apiRequest<WalletSnapshotDto | null>(`/wallet/${encodeURIComponent(walletId)}/snapshot`)
  },
}
