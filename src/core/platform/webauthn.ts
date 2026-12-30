/** `PublicKeyCredentialRequestOptions` as the server sends it: bytes are base64url. */
export interface PasskeyRequestJson {
  challenge: string
  rpId?: string
  timeout?: number
  userVerification?: string
  allowCredentials?: { id: string; type: string; transports?: string[] }[]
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
        allowCredentials: (options.allowCredentials ?? []).map(({ id, transports }) => ({
          type: 'public-key' as const,
          id: fromBase64Url(id),
          transports: transports as AuthenticatorTransport[] | undefined,
        })),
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

function toBase64Url(buffer: ArrayBuffer): string {
  const binary = Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join('')
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
