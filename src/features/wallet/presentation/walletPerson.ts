/** Someone on a wallet, or who can be added to it, as the screens draw them. */
export interface WalletPerson {
  id: string
  name: string
  /** Their place in the family, under the name. */
  detail: string
  avatar: string | null
  /** Admin of the wallet. */
  admin: boolean
}
