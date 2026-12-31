import type { PasskeyCreationJson, PasskeyRequestJson } from '@/core/platform/webauthn'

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
  /** ECDSA P-256, base64 SPKI DER: verifies what this user signs (envelope v3). */
  sign_public_key: string
  wrapped_sign_private_key: string
}

/** What a passkey opens (§4.13): the account's keys, wrapped under the password and the passkey. */
export interface PasskeyVaultDto extends SaltDto {
  public_key: string
  wrapped_private_key: string
  sign_public_key: string
  wrapped_sign_private_key: string
  passkey_wrapped_private_key: string
  passkey_wrapped_sign_private_key: string
}

/** `POST /auth/passkey/login` with `can_unlock` true (§4.13). */
export interface PasskeyLoginDto extends LoginDto, PasskeyVaultDto {}

export interface PasskeyChallengeDto {
  challenge_id: string
  options: PasskeyRequestJson
}

/** `POST /user/passkeys/options`. */
export interface PasskeyCreationDto {
  challenge_id: string
  options: PasskeyCreationJson
  /** Asks for another challenge without a new code, for 5 minutes. */
  grant: string
}

/** One entry of `GET /user/passkeys`. */
export interface PasskeyDto {
  id: string
  credential_id: string
  name: string
  created_at: string | null
  last_used_at: string | null
}

export interface CodeDto {
  email: string
  uuid: string
}

/** `POST /auth/pin/devices` (§4.7). */
export interface PinDeviceDto {
  id: string
  /** The server's half of the key that seals the unlockKey: used at once, never stored. */
  secret: string
  expires_at: string
}

/** `POST /auth/pin/devices/{id}/unlock` (§4.7). */
export interface PinUnlockDto {
  secret: string
  public_key: string
  wrapped_private_key: string
  sign_public_key: string
  wrapped_sign_private_key: string
}

/** The body of `POST /auth/register` (§4.2). */
export interface RegisterRequestDto {
  name: string
  email: string
  otp: string
  uuid: string
  salt: string
  iterations: number
  auth_key: string
  public_key: string
  wrapped_private_key: string
  sign_public_key: string
  wrapped_sign_private_key: string
}

export interface RegisterDto {
  id: string
  token: string
}

export interface AvatarDto {
  /** A temporary URL (valid 24 hours) of the stored picture. */
  avatar: string
}

export interface UserDto {
  id: string
  name: string
  email: string
  avatar: string | null
  config: {
    is_pin_enabled: number | boolean
    start_date_month: string | null
    passkey_count?: number
  } | null
  family: { id: string; role: 'Owner' | 'Admin' | 'Member' } | null
}

/** `POST /auth/change-password`: the same keys, wrapped under the new password. */
export interface ChangePasswordRequestDto {
  old_auth_key: string
  new_salt: string
  new_iterations: number
  new_auth_key: string
  new_wrapped_private_key: string
  new_wrapped_sign_private_key: string
  otp: string
  uuid: string
}

/** One entry of `GET /user/sessions`. */
export interface DeviceSessionDto {
  id: string
  device_name: string | null
  device_type: 'phone' | 'tablet' | 'computer' | null
  is_current: boolean
  signed_in_at: string | null
  last_active_at: string | null
}
