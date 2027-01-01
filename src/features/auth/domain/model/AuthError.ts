/** Why signing up or in, restoring or ending a session failed, in terms the UI can word. */
export type AuthError =
  /** Sign-up: the email already has an account. */
  | { kind: 'emailTaken' }
  /** Sign-up: the emailed code was not the one sent. */
  | { kind: 'wrongCode' }
  /** Changing the password: the current one is not right. */
  | { kind: 'wrongPassword' }
  /** Changing the Secret Key: there was no clear answer, so either key may work now. */
  | { kind: 'changeUnconfirmed' }
  /** Sign-up: the code can no longer be used, so a new one must be sent. */
  | { kind: 'codeExpired' }
  /** Too many wrong guesses: a new code must be sent. */
  | { kind: 'codeBurned' }
  /** Wrong email, password or Secret Key: the server cannot tell which. */
  | { kind: 'invalidCredentials' }
  /** Unlocking without the server: the password or Secret Key does not open the keys kept here. */
  | { kind: 'wrongOffline' }
  /** No server, and the saved Secret Key may only be used with one: it has to be typed. */
  | { kind: 'secretKeyNeeded' }
  | { kind: 'wrongPin'; attemptsLeft: number | null }
  /** Too many wrong PINs: the server takes none until the next sign-in with the password. */
  | { kind: 'pinBlocked' }
  /** This device can no longer unlock with the PIN (expired, revoked, or its key is unreadable). */
  | { kind: 'pinUnlockGone' }
  /** The passkey dialog was closed or timed out, or the server could not verify what it gave. */
  | { kind: 'passkeyFailed' }
  /** The account no longer has this passkey. */
  | { kind: 'passkeyUnknown' }
  /** This passkey, or this browser, gives nothing that opens the data. */
  | { kind: 'passkeyCannotUnlock' }
  /** The server has passkeys switched off. */
  | { kind: 'passkeyUnavailable' }
  /** Adding a passkey: this device or password manager already has one of the account. */
  | { kind: 'passkeyExists' }
  /** Adding a passkey: the account has as many as it can have. */
  | { kind: 'passkeyLimit' }
  /** The new passkey was made on the device but not saved. `unsure`: it may have been all the same. */
  | { kind: 'passkeyNotSaved'; unsure: boolean }
  | { kind: 'accountDisabled'; message: string }
  | { kind: 'rateLimited'; retryAfter: number | null }
  /** No network, a server error, or a server or proxy that rejects this origin. */
  | { kind: 'unreachable' }
  /** Signed in, but the keys stored on the server could not be opened. */
  | { kind: 'keysUnreadable' }
  | { kind: 'invalidSecretKey' }
  /** The Secret Key saved on this device can no longer be read, e.g. site data was cleared. */
  | { kind: 'savedSecretKeyLost' }
  /** The browser lacks WebCrypto, e.g. the app is served over http from a non-localhost address. */
  | { kind: 'unsupportedBrowser' }
  /** Profile photo: the server refused the picture (not an image it accepts, or too large). */
  | { kind: 'invalidPhoto' }
  | { kind: 'unexpected' }

/** Thrown by the auth use cases and repositories, like a sealed exception class on Android. */
export class AuthFailure extends Error {
  constructor(readonly error: AuthError) {
    super(error.kind)
    this.name = 'AuthFailure'
  }
}
