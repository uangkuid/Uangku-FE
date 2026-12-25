/** Where a wallet stands on being deleted, as the backend has it now. */
export interface WalletDeletion {
  canRequestDelete: boolean
  deleteRequested: boolean
}
