/** Why signing in, restoring or ending a session failed, in terms the UI can word. */
export type AuthError =
  /** Wrong email, password or Secret Key: the server cannot tell which. */
  | { kind: 'invalidCredentials' }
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
  | { kind: 'unexpected' }

/** Thrown by the auth use cases and repositories, like a sealed exception class on Android. */
export class AuthFailure extends Error {
  constructor(readonly error: AuthError) {
    super(error.kind)
    this.name = 'AuthFailure'
  }
}
