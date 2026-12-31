/** Who signed in on this device last, offered again at sign-in so the email is not typed. */
export interface RememberedAccount {
  userId: string
  name: string
  email: string
}

/** One account per browser. It outlives the session, until the user removes it. */
export interface RememberedAccountRepository {
  find(): RememberedAccount | null
  keep(account: RememberedAccount): void
  drop(): void
}
