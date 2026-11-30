/** Response shapes of the auth endpoints, as the backend sends them (`docs/api-contract.md` §4). */

export interface SaltDto {
  salt: string
  iterations: number
}

export interface LoginDto {
  id: string
  name: string
  avatar: string | null
  token: string
  public_key: string
  wrapped_private_key: string
}

export interface UserDto {
  id: string
  name: string
  email: string
  avatar: string | null
  config: { is_pin_enabled: number | boolean; start_date_month: string | null } | null
  family: { id: string; role: 'Owner' | 'Admin' | 'Member' } | null
}
