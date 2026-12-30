import { afterEach, describe, expect, it, vi } from 'vitest'
import { webauthn } from '../webauthn'

const bytes = (...values: number[]) => new Uint8Array(values).buffer
const PRF_INPUT = new TextEncoder().encode('prf-input')

/** Puts a passkey dialog into jsdom, which has none, that answers with `prf`. */
function browser(prf?: unknown) {
  const get = vi.fn<(options: CredentialRequestOptions) => Promise<unknown>>(async () => ({
    id: '-_8',
    rawId: bytes(0xfb, 0xff),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: bytes(1),
      authenticatorData: bytes(2),
      signature: bytes(3),
      userHandle: bytes(4),
    },
    getClientExtensionResults: () => ({ prf }),
  }))
  vi.stubGlobal('PublicKeyCredential', class {})
  vi.stubGlobal('navigator', { credentials: { get } })
  return get
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('webauthn', () => {
  it('is not supported without the browser API', () => {
    expect(webauthn.isSupported()).toBe(false)
    browser()
    expect(webauthn.isSupported()).toBe(true)
  })

  it('asks for user verification and the PRF of the fixed input', async () => {
    const get = browser()

    await webauthn.use(
      { challenge: '-_8', rpId: 'orata.id', allowCredentials: [{ id: 'AQI', type: 'public-key' }] },
      PRF_INPUT,
    )

    const { publicKey } = get.mock.calls[0]![0]
    expect(publicKey).toMatchObject({ rpId: 'orata.id', userVerification: 'required' })
    expect([...(publicKey!.challenge as Uint8Array)]).toEqual([0xfb, 0xff])
    expect([...(publicKey!.allowCredentials![0]!.id as Uint8Array)]).toEqual([1, 2])
    const { first } = publicKey!.extensions!.prf!.eval!
    expect([...(first as Uint8Array)]).toEqual([...PRF_INPUT])
  })

  it('keeps the PRF result out of what is sent', async () => {
    const secret = new Uint8Array(32).fill(7)
    browser({ results: { first: secret.buffer } })

    const { credential, prfOutput } = await webauthn.use({ challenge: 'AA' }, PRF_INPUT)

    expect(prfOutput).toEqual(secret)
    expect(credential).toEqual({
      id: '-_8',
      rawId: '-_8',
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: 'AQ',
        authenticatorData: 'Ag',
        signature: 'Aw',
        userHandle: 'BA',
      },
      clientExtensionResults: {},
    })
    // Zeroing what the app got zeroes the browser's bytes too.
    prfOutput!.fill(0)
    expect(secret.every((byte) => byte === 0)).toBe(true)
  })

  it.each([undefined, { enabled: true }, { results: { first: bytes(1, 2) } }])(
    'has no PRF output for %o',
    async (prf) => {
      browser(prf)
      expect((await webauthn.use({ challenge: 'AA' }, PRF_INPUT)).prfOutput).toBeNull()
    },
  )
})
