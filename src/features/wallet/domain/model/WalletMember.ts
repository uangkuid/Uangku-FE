/** Someone who may use a wallet. Their name is the family's to tell (`features/family`). */
export interface WalletMember {
  userId: string
  /** Admin of this wallet, which is not the same as an admin of the family. */
  admin: boolean
  /** A temporary URL. */
  avatar: string | null
}
