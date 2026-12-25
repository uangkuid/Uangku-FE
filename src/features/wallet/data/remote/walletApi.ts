import { apiRequest } from '@/core/network/apiClient'
import type {
  CreatedWalletDto,
  CreateWalletRequest,
  RenameWalletRequest,
  WalletDto,
  WalletMemberDto,
  WalletSnapshotDto,
  WalletStatusRequest,
} from './dto'

const walletPath = (walletId: string) => `/wallet/${encodeURIComponent(walletId)}`

/** The wallet endpoints, like a Retrofit service interface. */
export const walletApi = {
  /** The personal wallets, or with `familyId` that family's wallets the user has access to. */
  list(page: number, familyId?: string) {
    const family = familyId ? `&family_id=${encodeURIComponent(familyId)}` : ''
    return apiRequest<WalletDto[]>(`/wallet?page=${page}${family}`)
  },

  members(walletId: string, page: number) {
    return apiRequest<WalletMemberDto[]>(`${walletPath(walletId)}/member?page=${page}`)
  },

  removeMember(walletId: string, userId: string) {
    return apiRequest<null>(
      `/wallet/${encodeURIComponent(walletId)}/member/${encodeURIComponent(userId)}/revoke`,
      { method: 'POST' },
    )
  },

  addMember(walletId: string, body: { user_id: string }) {
    return apiRequest<null>(`${walletPath(walletId)}/member`, { method: 'POST', body })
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

  requestDeletion(walletId: string) {
    return apiRequest<{ id: string; wallet: string; status: 'requested' }>(
      `${walletPath(walletId)}/delete-request`,
      { method: 'POST' },
    )
  },

  setStatus(walletId: string, body: WalletStatusRequest) {
    return apiRequest<null>(`${walletPath(walletId)}/status`, { method: 'POST', body })
  },
}
