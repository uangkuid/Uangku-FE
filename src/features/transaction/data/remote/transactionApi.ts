import { apiRequest } from '@/core/network/apiClient'
import type {
  CreateTransactionRequest,
  CreateTransferRequest,
  DeleteTransactionRequest,
  DeleteTransferRequest,
  TransactionDto,
  UpdateTransactionRequest,
  UpdateTransferRequest,
} from './dto'

/** The most the backend allows. */
export const TRANSACTION_PAGE_SIZE = 100

export interface TransactionQuery {
  from: string
  to: string
  walletId?: string
  /** With it: what anyone recorded in this family's wallets. Without: what the user did. */
  familyId?: string
}

/** The transaction endpoints, like a Retrofit service interface. */
export const transactionApi = {
  list({ from, to, walletId, familyId }: TransactionQuery, page: number) {
    const query = new URLSearchParams({
      start_date: from,
      end_date: to,
      ...(walletId && { wallet_id: walletId }),
      ...(familyId && { family_id: familyId }),
      per_page: String(TRANSACTION_PAGE_SIZE),
      page: String(page),
    })
    return apiRequest<TransactionDto[]>(`/transaction?${query}`)
  },

  create(body: CreateTransactionRequest) {
    return apiRequest<{ id: string; revision: number }>('/transaction', { method: 'POST', body })
  },

  update(id: string, body: UpdateTransactionRequest) {
    return apiRequest<unknown>(`/transaction/${encodeURIComponent(id)}`, { method: 'PUT', body })
  },

  remove(id: string, body: DeleteTransactionRequest) {
    return apiRequest<null>(`/transaction/${encodeURIComponent(id)}`, { method: 'DELETE', body })
  },

  createTransfer(body: CreateTransferRequest) {
    return apiRequest<unknown>('/transaction/transfer', { method: 'POST', body })
  },

  updateTransfer(id: string, body: UpdateTransferRequest) {
    return apiRequest<unknown>(`/transaction/transfer/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body,
    })
  },

  removeTransfer(id: string, body: DeleteTransferRequest) {
    return apiRequest<unknown>(`/transaction/transfer/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body,
    })
  },
}
