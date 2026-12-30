/** `PublicKeyCredentialRequestOptions` as the server sends it: bytes are base64url. */
export interface PasskeyRequestJson {
  challenge: string
  rpId?: string
  timeout?: number
  userVerification?: string
  allowCredentials?: { id: string; type: string; transports?: string[] }[]
}

/** `PublicKeyCredentialCreationOptions` as the server sends it: bytes are base64url. */
export interface PasskeyCreationJson {
  challenge: string
  rp: { id?: string; name: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: { type: string; alg: number }[]
  timeout?: number
  excludeCredentials?: { id: string; type: string; transports?: string[] }[]
}

/** A new passkey as the server takes it. It has no room for the PRF result, on purpose. */
export interface PasskeyAttestationJson {
  id: string
  rawId: string
  type: string
  authenticatorAttachment?: string
  response: { clientDataJSON: string; attestationObject: string; transports: string[] }
  clientExtensionResults: Record<string, never>
}

export interface NewPasskey {
  credential: PasskeyAttestationJson
  /** Like `PasskeyAssertion.prfOutput`. Often null here: many give it only once they are used. */
  prfOutput: Uint8Array | null
  /** Whether using it will give a PRF result. */
  prfEnabled: boolean
  /** Which product keeps it (a UUID, all zeros when it does not say), or null if unreadable. */
  aaguid: string | null
}

/** A used passkey as the server takes it. It has no room for the PRF result, on purpose. */
export interface PasskeyAssertionJson {
  id: string
  rawId: string
  type: string
  authenticatorAttachment?: string
  response: {
    clientDataJSON: string
    authenticatorData: string
    signature: string
    userHandle?: string
  }
  clientExtensionResults: Record<string, never>
}

export interface PasskeyAssertion {
  credential: PasskeyAssertionJson
  /**
   * The 32 secret bytes that only this passkey gives, or null when it (or the browser) gives none.
   * They open the account's keys: never send, store or log them, and zero them after use.
   */
  prfOutput: Uint8Array | null
}

const PRF_BYTES = 32

/**
 * The one place that touches `navigator.credentials`, like a wrapper around Android's
 * CredentialManager. Whether this device has a passkey of its own does not matter: it may be on a
 * phone, used through a QR code.
 */
export const webauthn = {
  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.PublicKeyCredential === 'function' &&
      typeof navigator.credentials?.get === 'function'
    )
  },

  /**
   * Shows the system's passkey dialog. Rejects with whatever the browser throws, `NotAllowedError`
   * for a dialog that was closed or timed out. Call it right in a click: Safari asks for one.
   */
  async use(
    options: PasskeyRequestJson,
    prfInput: Uint8Array,
    signal?: AbortSignal,
  ): Promise<PasskeyAssertion> {
    const credential = (await navigator.credentials.get({
      signal,
      publicKey: {
        challenge: fromBase64Url(options.challenge),
        rpId: options.rpId,
        timeout: options.timeout,
        // The PRF result may differ without it, and the server refuses it.
        userVerification: 'required',
        allowCredentials: descriptors(options.allowCredentials),
        extensions: { prf: { eval: { first: new Uint8Array(prfInput) } } },
      },
    })) as PublicKeyCredential | null
    if (!credential) throw new DOMException('No passkey was used', 'NotAllowedError')

    const response = credential.response as AuthenticatorAssertionResponse
    return {
      prfOutput: prfOutputOf(credential),
      credential: {
        id: credential.id,
        rawId: toBase64Url(credential.rawId),
        type: credential.type,
        authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
        response: {
          clientDataJSON: toBase64Url(response.clientDataJSON),
          authenticatorData: toBase64Url(response.authenticatorData),
          signature: toBase64Url(response.signature),
          userHandle: response.userHandle ? toBase64Url(response.userHandle) : undefined,
        },
        clientExtensionResults: {},
      },
    }
  },

  /**
   * Shows the system's dialog that makes a passkey. Rejects like `use`, and with `InvalidStateError`
   * when the device or password manager already has one of `excludeCredentials`.
   */
  async create(
    options: PasskeyCreationJson,
    prfInput: Uint8Array,
    signal?: AbortSignal,
  ): Promise<NewPasskey> {
    const credential = (await navigator.credentials.create({
      signal,
      publicKey: {
        challenge: fromBase64Url(options.challenge),
        rp: options.rp,
        user: { ...options.user, id: fromBase64Url(options.user.id) },
        pubKeyCredParams: options.pubKeyCredParams.map(({ alg }) => ({ type: 'public-key', alg })),
        timeout: options.timeout,
        excludeCredentials: descriptors(options.excludeCredentials),
        // Signing in asks for no email, so the passkey itself has to know its account.
        authenticatorSelection: {
          residentKey: 'required',
          requireResidentKey: true,
          userVerification: 'required',
        },
        attestation: 'none',
        extensions: { prf: { eval: { first: new Uint8Array(prfInput) } } },
      },
    })) as PublicKeyCredential | null
    if (!credential) throw new DOMException('No passkey was made', 'NotAllowedError')

    const response = credential.response as AuthenticatorAttestationResponse
    const prfOutput = prfOutputOf(credential)
    return {
      prfOutput,
      prfEnabled: prfOutput !== null || !!credential.getClientExtensionResults().prf?.enabled,
      aaguid: aaguidOf(response),
      credential: {
        id: credential.id,
        rawId: toBase64Url(credential.rawId),
        type: credential.type,
        authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
        response: {
          clientDataJSON: toBase64Url(response.clientDataJSON),
          attestationObject: toBase64Url(response.attestationObject),
          transports: response.getTransports?.() ?? [],
        },
        clientExtensionResults: {},
      },
    }
  },

  /** Lets the password manager drop a passkey the server does not know. Best effort. */
  forgetUnknown(rpId: string | undefined, credentialId: string): void {
    const api = window.PublicKeyCredential as unknown as {
      signalUnknownCredential?: (which: { rpId: string; credentialId: string }) => Promise<void>
    }
    if (!rpId || !api.signalUnknownCredential) return
    api.signalUnknownCredential({ rpId, credentialId }).catch(() => undefined)
  },
}

/** A view on the browser's own bytes, so that zeroing it leaves no copy behind. */
function prfOutputOf(credential: PublicKeyCredential): Uint8Array | null {
  const first = credential.getClientExtensionResults().prf?.results?.first
  if (!first) return null
  const bytes = ArrayBuffer.isView(first)
    ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength)
    : new Uint8Array(first)
  return bytes.length === PRF_BYTES ? bytes : null
}

/** The authenticator data has it after the RP ID's hash (32), the flags (1) and the counter (4). */
function aaguidOf(response: AuthenticatorAttestationResponse): string | null {
  const data = response.getAuthenticatorData?.()
  if (!data || data.byteLength < 53) return null
  const hex = Array.from(new Uint8Array(data, 37, 16), (byte) => byte.toString(16).padStart(2, '0'))
  return hex.join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

function descriptors(credentials: { id: string; transports?: string[] }[] = []) {
  return credentials.map(({ id, transports }) => ({
    type: 'public-key' as const,
    id: fromBase64Url(id),
    transports: transports as AuthenticatorTransport[] | undefined,
  }))
}

/** 32 random bytes, for using a passkey only for what it gives here. No server checks it. */
export function localChallenge(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)).buffer)
}

function toBase64Url(buffer: ArrayBuffer): string {
  const binary = Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join('')
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
