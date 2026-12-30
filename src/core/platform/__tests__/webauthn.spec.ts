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

const AAGUID = 'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4'

/** The same for making one, by Google Password Manager. */
function maker(prf?: unknown) {
  const data = new Uint8Array(60)
  data.set(
    AAGUID.replace(/-/g, '')
      .match(/../g)!
      .map((hex) => parseInt(hex, 16)),
    37,
  )
  const create = vi.fn<(options: CredentialCreationOptions) => Promise<unknown>>(async () => ({
    id: '-_8',
    rawId: bytes(0xfb, 0xff),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: bytes(1),
      attestationObject: bytes(2),
      getTransports: () => ['internal'],
      getAuthenticatorData: () => data.buffer,
    },
    getClientExtensionResults: () => ({ prf }),
  }))
  vi.stubGlobal('navigator', { credentials: { create } })
  return create
}
const CREATION = {
  challenge: '-_8',
  rp: { id: 'orata.id', name: 'Orata' },
  user: { id: 'AQI', name: 'budi@uangku.id', displayName: 'Budi' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  excludeCredentials: [{ id: 'AwQ', type: 'public-key' }],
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

  it('makes a passkey that can be found without an email and verifies its user', async () => {
    const create = maker()

    await webauthn.create(CREATION, PRF_INPUT)

    const { publicKey } = create.mock.calls[0]![0]
    expect(publicKey!.authenticatorSelection).toEqual({
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    })
    expect([...(publicKey!.user.id as Uint8Array)]).toEqual([1, 2])
    expect([...(publicKey!.excludeCredentials![0]!.id as Uint8Array)]).toEqual([3, 4])
    const { first } = publicKey!.extensions!.prf!.eval!
    expect([...(first as Uint8Array)]).toEqual([...PRF_INPUT])
  })

  it('keeps the PRF result of a new passkey out of what is sent', async () => {
    const secret = new Uint8Array(32).fill(7)
    maker({ enabled: true, results: { first: secret.buffer } })

    expect(await webauthn.create(CREATION, PRF_INPUT)).toEqual({
      prfOutput: secret,
      prfEnabled: true,
      aaguid: AAGUID,
      credential: {
        id: '-_8',
        rawId: '-_8',
        type: 'public-key',
        authenticatorAttachment: 'platform',
        response: { clientDataJSON: 'AQ', attestationObject: 'Ag', transports: ['internal'] },
        clientExtensionResults: {},
      },
    })
  })

  it.each([
    [undefined, false],
    [{ enabled: false }, false],
    [{ enabled: true }, true],
  ])('says of a new passkey with %o whether using it gives a result', async (prf, enabled) => {
    maker(prf)
    expect(await webauthn.create(CREATION, PRF_INPUT)).toMatchObject({
      prfOutput: null,
      prfEnabled: enabled,
    })
  })

  it.each([undefined, { enabled: true }, { results: { first: bytes(1, 2) } }])(
    'has no PRF output for %o',
    async (prf) => {
      browser(prf)
      expect((await webauthn.use({ challenge: 'AA' }, PRF_INPUT)).prfOutput).toBeNull()
    },
  )
})
