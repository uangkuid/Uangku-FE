import type { EnvelopeContextInput, FamilyKey } from '@uangku/core-crypto'
import { familyKeyring } from './familyKeyring'
import { keyPins, type KeyPinStore } from './keyPins'
import { checkOwner, type Owner } from './ownEnvelopes'
import { uangkuCrypto } from './uangkuCrypto'

/** An opened envelope; `unverified` when nobody this device trusts vouches for its writer. */
export interface Opened {
  text: string | null
  unverified?: boolean
}

/** An envelope that does not open, or was not asked for. */
export const NOTHING: Opened = { text: null }

/** What a write has to build on was written by a member whose keys are not verified here. */
export class UnverifiedWriterError extends Error {
  constructor() {
    super('The writer is not verified')
    this.name = 'UnverifiedWriterError'
  }
}

/** Opens what the user's family sealed, for every feature that keeps family data. */
export class FamilyEnvelopes {
  constructor(
    /** Reads the family's current key again into `familyKeyring`. */
    private readonly openKey: (familyId: string) => Promise<unknown>,
    private readonly pins: KeyPinStore = keyPins,
  ) {}

  /** The family's open key, read again when the server's data is sealed to another version. */
  async key(owner: Owner, familyId: string, keyVersion?: number | null): Promise<FamilyKey> {
    const key = familyKeyring.get(familyId)
    if (key && (keyVersion == null || key.keyVersion === keyVersion)) return key
    return this.reopen(owner, familyId)
  }

  /** Reads the family's key again: the backend says that it was rotated, or it does not fit. */
  async reopen(owner: Owner, familyId: string): Promise<FamilyKey> {
    await this.openKey(familyId)
    checkOwner(owner)
    const key = familyKeyring.get(familyId)
    if (!key) throw new Error('The family key is not open')
    return key
  }

  /**
   * A family envelope, opened only when its writer is the user or someone whose signing key was
   * verified on this device: the family's public key is no secret, so anyone could seal to it.
   */
  async open(
    owner: Owner,
    key: FamilyKey,
    envelope: string,
    context: EnvelopeContextInput,
  ): Promise<Opened> {
    try {
      const library = uangkuCrypto()
      const writer = await library.envelopeSigner(envelope)
      const signKeys =
        writer === owner.userId
          ? [owner.session.signPublicKeyBase64]
          : this.pins.signKeysOf(owner.userId, writer)
      for (const signKey of signKeys) {
        try {
          return { text: await library.openFamilyEnvelope(key, envelope, context, signKey) }
        } catch (error) {
          // A writer who reset their password has several keys; one of them must have signed.
          if ((error as { code?: unknown }).code !== 'SIGNATURE_INVALID') return NOTHING
        }
      }
      return { text: null, unverified: true }
    } catch {
      return NOTHING
    }
  }
}
