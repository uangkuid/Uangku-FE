import { apiRequest } from '@/core/network/apiClient'
import type {
  CreatedWalletDto,
  CreateWalletRequest,
  RenameWalletRequest,
  WalletDto,
  WalletSnapshotDto,
  WalletStatusRequest,
} from './dto'

const walletPath = (walletId: string) => `/wallet/${encodeURIComponent(walletId)}`

/** The wallet endpoints, like a Retrofit service interface. */
export const walletApi = {
  /** Personal wallets only: with any `family_id` the backend lists every wallet (§7 B15). */
  list(page: number) {
    return apiRequest<WalletDto[]>(`/wallet?page=${page}`)
  },

  /** The last snapshot, or null while the wallet has no transaction. */
  snapshot(walletId: string) {
    return apiRequest<WalletSnapshotDto | null>(`${walletPath(walletId)}/snapshot`)
  },

  create(body: CreateWalletRequest) {
    return apiRequest<CreatedWalletDto>('/wallet', { method: 'POST', body })
  },

  rename(walletId: string, body: RenameWalletRequest) {
    return apiRequest<{ id: string; revision: number }>(walletPath(walletId), {
      method: 'PUT',
      body,
    })
  },

  setStatus(walletId: string, body: WalletStatusRequest) {
    return apiRequest<null>(`${walletPath(walletId)}/status`, { method: 'POST', body })
  },
}
