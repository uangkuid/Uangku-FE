export type FamilyRole = 'Owner' | 'Admin' | 'Member'

/** The signed-in user. */
export interface User {
  id: string
  name: string
  email: string
  avatar: string | null
  isPinEnabled: boolean
  /** The user's active family, if any. A user belongs to one family at most. */
  family: { id: string; role: FamilyRole } | null
}

/** The letter shown in the account button. */
export function userInitials(name: string) {
  return name.trim().charAt(0).toUpperCase() || '?'
}
