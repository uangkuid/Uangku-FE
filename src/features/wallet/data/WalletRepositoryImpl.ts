import { EnvelopeContextInput, type FamilyKey } from '@uangku/core-crypto'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { keyPins, type KeyPinStore } from '@/core/crypto/keyPins'
import { checkOwner, currentOwner, open, seal, type Owner } from '@/core/crypto/ownEnvelopes'
import { parseRupiah } from '@/core/common/rupiah'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type { UserWallet } from '../domain/model/UserWallet'
import type { WalletBalance } from '../domain/model/WalletBalance'
import type { WalletMember } from '../domain/model/WalletMember'
import type { WalletRepository } from '../domain/WalletRepository'
import type { WalletDto } from './remote/dto'
import { toUserWallet } from './remote/mappers'
import { walletApi } from './remote/walletApi'

/** What a new wallet starts with: whole rupiah as text (`docs/api-contract.md` §3.3). */
const STARTING_BALANCE = '0'

/** What a rename needs that the domain model does not carry. */
interface WalletState {
  /** Null for a personal wallet. */
  familyId: string | null
  revision: number
  /** The starting amount's plaintext, sealed again on every update; null when it did not open. */
  amount: string | null
}

/** An envelope that does not open, or was not asked for. */
const NOTHING: Opened = { text: null }

/** Envelope contexts (`docs/api-contract.md` §3.3): a wallet is its own scope. */
const walletContext = (id: string, field: 'name' | 'amount', revision: number) =>
  new EnvelopeContextInput('wallets', id, field, id, revision)
const snapshotContext = (walletId: string, revision: number) =>
  new EnvelopeContextInput('wallet_snapshots', walletId, 'balance', walletId, revision)

/** An opened envelope; `unverified` when nobody this device trusts vouches for its writer. */
interface Opened {
  text: string | null
  unverified?: boolean
}

type Open = (envelope: string, context: EnvelopeContextInput) => Promise<Opened>

export class WalletRepositoryImpl implements WalletRepository {
  /** Per wallet id, as last read or written by this page. */
  private readonly states = new Map<string, WalletState>()
  /**
   * The highest revisions seen, per wallet and per wallet's snapshots. A lower one later on is a
   * rollback (the server serving an older, still validly signed version) and does not open.
   */
  private readonly highestWallet = new Map<string, number>()
  private readonly highestSnapshot = new Map<string, number>()
  /** The owner these maps describe: another account starts them over. */
  private mapsOwner: string | null = null

  constructor(
    /** Reads the family's current key again into `familyKeyring`. */
    private readonly reopenFamilyKey: (familyId: string) => Promise<unknown>,
    private readonly pins: KeyPinStore = keyPins,
  ) {}

  /**
   * Every personal wallet with its current balance: the last snapshot's, or the starting balance
   * while there is no snapshot (§4.10). One wallet that does not open comes back with nulls rather
   * than failing the list. A snapshot that cannot be read fails the list, once every request has
   * settled, so that a Retry never runs alongside requests still on their way.
   */
  async getWallets(): Promise<UserWallet[]> {
    const owner = this.owner()

    // A sign-out or another account changes the keys: no further request is made for this read.
    const dtos = await this.list(owner)
    return this.openAll(dtos, async (envelope, context) => ({
      text: await open(owner, envelope, context),
    }))
  }

  /**
   * Like `getWallets`, for the family's wallets the user was added to. What another member wrote opens
   * only when their keys are verified on this device (`keyPins`).
   */
  async getFamilyWallets(familyId: string): Promise<UserWallet[]> {
    const owner = this.owner()
    const { dtos, key } = await this.listFamily(owner, familyId)
    if (!key) return []
    return this.openAll(dtos, (envelope, context) =>
      this.openFromFamily(owner, key, envelope, context),
    )
  }

  /**
   * The family's wallets and the key they are sealed to. A rotation can commit between the list and
   * the key: the list is then read once more, since neither version opens the other's envelopes.
   */
  private async listFamily(owner: Owner, familyId: string) {
    for (let attempt = 1; ; attempt++) {
      // The list must not hold another family's wallets, whatever the server answers.
      const dtos = (await this.list(owner, familyId)).filter((dto) => dto.family_id === familyId)
      if (!dtos.length) return { dtos, key: null }
      const version = dtos[0]!.key_version
      const key = await this.familyKey(owner, familyId, version)
      if (version == null || key.keyVersion === version) return { dtos, key }
      if (attempt === 2) throw new Error('The family key changed while its wallets were read')
    }
  }

  private async openAll(dtos: WalletDto[], openEnvelope: Open): Promise<UserWallet[]> {
    const results = await Promise.allSettled(
      dtos.map(async (dto) => {
        const snapshot = (await walletApi.snapshot(dto.id)).data
        const fresh = this.raise(this.highestWallet, dto.id, dto.revision)
        const [openedName, openedAmount, openedBalance] = await Promise.all([
          fresh ? openEnvelope(dto.name, walletContext(dto.id, 'name', dto.revision)) : NOTHING,
          fresh ? openEnvelope(dto.amount, walletContext(dto.id, 'amount', dto.revision)) : NOTHING,
          snapshot && this.raise(this.highestSnapshot, dto.id, snapshot.revision)
            ? openEnvelope(snapshot.balance, snapshotContext(dto.id, snapshot.revision))
            : NOTHING,
        ])
        const name = openedName.text
        const amount = openedAmount.text
        const unverified = [openedName, openedAmount, openedBalance].some((item) => item.unverified)
        // A rename or another read may have seen a newer revision while these were opening: what
        // was opened is then out of date, and is neither kept nor shown.
        const current = fresh && this.isCurrent(this.highestWallet, dto.id, dto.revision)
        const familyId = dto.family_id ?? null
        if (current) this.states.set(dto.id, { familyId, revision: dto.revision, amount })
        if (snapshot) {
          const balance = this.isCurrent(this.highestSnapshot, dto.id, snapshot.revision)
            ? openedBalance.text
            : null
          return toUserWallet(dto, current ? name : null, balance, unverified)
        }
        // No snapshot although one was seen before: the server is holding it back, and the
        // starting balance would show an older amount as the current one.
        const balance = current && !this.highestSnapshot.has(dto.id) ? amount : null
        return toUserWallet(dto, current ? name : null, balance, unverified)
      }),
    )
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
    return results.map((result) => (result as PromiseFulfilledResult<UserWallet>).value)
  }

  /**
   * Seals the name and the starting balance to the user's own public key, or the family's, so that the
   * server only ever holds ciphertext, and keeps the plaintext it already knows rather than reading it
   * back. The id is made here because it is part of what the envelopes are sealed for.
   */
  async createWallet(name: string, familyId?: string): Promise<UserWallet> {
    const owner = this.owner()
    const id = crypto.randomUUID()
    const created = await this.retryAfterRotation(familyId ?? null, async () => {
      const to = await this.recipient(owner, familyId ?? null)
      const [sealedName, sealedAmount] = await Promise.all([
        seal(owner, name, walletContext(id, 'name', 1), to.publicKey),
        seal(owner, STARTING_BALANCE, walletContext(id, 'amount', 1), to.publicKey),
      ])
      // The request takes the access token of whoever is signed in when it goes out: never send
      // ciphertext sealed to another account's key under this one's token.
      checkOwner(owner)
      return (await walletApi.create({ id, name: sealedName, amount: sealedAmount, ...to.body }))
        .data
    })
    this.states.set(created.id, {
      familyId: familyId ?? null,
      revision: created.revision,
      amount: STARTING_BALANCE,
    })
    this.raise(this.highestWallet, created.id, created.revision)
    return {
      id: created.id,
      name,
      balance: 0,
      family: familyId !== undefined,
      // Whoever makes a wallet is its admin.
      canManage: true,
      unverified: false,
      sleeping: false,
      createdAt: new Date().toISOString(),
    }
  }

  /**
   * Both envelopes are bound to the wallet's revision, so a rename seals the starting amount again
   * for the next one. When another device got there first, or the family rotated its key (409), the
   * wallet is read again and the rename is tried once more on top of it.
   */
  async renameWallet(id: string, name: string): Promise<void> {
    const owner = this.owner()
    try {
      await this.rename(owner, id, name)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      const familyId = this.states.get(id)?.familyId ?? null
      if (familyId) await this.reopenFamilyKey(familyId)
      await this.reload(owner, id, familyId)
      await this.rename(owner, id, name)
    }
  }

  async setWalletSleeping(id: string, sleeping: boolean): Promise<void> {
    await walletApi.setStatus(id, { status: sleeping ? 'inactive' : 'active' })
  }

  async readBalance(id: string): Promise<WalletBalance> {
    const owner = this.owner()
    // A transaction may store a newer balance while one is being read: that one is read instead. A
    // server that keeps answering with an old one gets no second chance.
    const balance = (await this.currentBalance(owner, id)) ?? (await this.currentBalance(owner, id))
    if (!balance) throw new Error('The balance is not open')
    return balance
  }

  /** Null when a newer snapshot than the one answered is known by the time it is open. */
  private async currentBalance(owner: Owner, id: string): Promise<WalletBalance | null> {
    const snapshot = (await walletApi.snapshot(id)).data
    checkOwner(owner)
    if (snapshot) {
      if (!this.raise(this.highestSnapshot, id, snapshot.revision)) return null
      const opened = await open(owner, snapshot.balance, snapshotContext(id, snapshot.revision))
      if (!this.isCurrent(this.highestSnapshot, id, snapshot.revision)) return null
      const amount = parseRupiah(opened)
      if (amount === null) throw new Error('The balance is not open')
      return { amount, snapshotId: snapshot.id, revision: snapshot.revision }
    }
    // A snapshot seen before is being held back: the starting balance would be an older amount.
    if (this.highestSnapshot.has(id)) return null
    if (!this.states.has(id)) await this.reload(owner, id, null)
    if (this.highestSnapshot.has(id)) return null
    const amount = parseRupiah(this.states.get(id)?.amount ?? null)
    if (amount === null) throw new Error('The balance is not open')
    return { amount, snapshotId: null, revision: 0 }
  }

  balanceStored(id: string, revision: number) {
    this.raise(this.highestSnapshot, id, revision)
  }

  async getMembers(walletId: string): Promise<WalletMember[]> {
    const owner = this.owner()
    const members = await fetchAllPages((page) => {
      checkOwner(owner)
      return walletApi.members(walletId, page)
    })
    checkOwner(owner)
    return members.map((dto) => ({
      userId: dto.id,
      admin: dto.role === 'Admin',
      avatar: dto.avatar,
    }))
  }

  async addMember(walletId: string, userId: string): Promise<void> {
    await walletApi.addMember(walletId, { user_id: userId })
  }

  async removeMember(walletId: string, userId: string): Promise<void> {
    await walletApi.removeMember(walletId, userId)
  }

  private async rename(owner: Owner, id: string, name: string) {
    const state = this.states.get(id)
    // Without the starting amount's plaintext, renaming would make it unreadable for good.
    if (!state || state.amount === null) throw new Error('The wallet is not open')
    const revision = state.revision + 1
    const to = await this.recipient(owner, state.familyId)
    const [sealedName, sealedAmount] = await Promise.all([
      seal(owner, name, walletContext(id, 'name', revision), to.publicKey),
      seal(owner, state.amount, walletContext(id, 'amount', revision), to.publicKey),
    ])
    checkOwner(owner)
    await walletApi.rename(id, { name: sealedName, amount: sealedAmount, revision, ...to.body })
    this.states.set(id, { familyId: state.familyId, revision, amount: state.amount })
    this.raise(this.highestWallet, id, revision)
  }

  /** Reads one wallet's current revision and starting amount again (there is no single-wallet read). */
  private async reload(owner: Owner, id: string, familyId: string | null) {
    const { dtos, key } = familyId
      ? await this.listFamily(owner, familyId)
      : { dtos: await this.list(owner), key: null }
    const dto: WalletDto | undefined = dtos.find((item) => item.id === id)
    if (!dto || !this.raise(this.highestWallet, id, dto.revision)) {
      throw new Error('The wallet changed and could not be read again')
    }
    const context = walletContext(id, 'amount', dto.revision)
    const amount = key
      ? (await this.openFromFamily(owner, key, dto.amount, context)).text
      : await open(owner, dto.amount, context)
    this.states.set(id, { familyId, revision: dto.revision, amount })
  }

  private async list(owner: Owner, familyId?: string): Promise<WalletDto[]> {
    const dtos = await fetchAllPages((page) => {
      checkOwner(owner)
      return walletApi.list(page, familyId)
    })
    checkOwner(owner)
    return dtos
  }

  /** The family's open key, read again when the server's wallets are sealed to another version. */
  private async familyKey(
    owner: Owner,
    familyId: string,
    keyVersion?: number | null,
  ): Promise<FamilyKey> {
    let key = familyKeyring.get(familyId)
    if (!key || (keyVersion != null && key.keyVersion !== keyVersion)) {
      await this.reopenFamilyKey(familyId)
      checkOwner(owner)
      key = familyKeyring.get(familyId)
    }
    if (!key) throw new Error('The family key is not open')
    return key
  }

  /** Whom a write is sealed to, and what the request says about it. */
  private async recipient(owner: Owner, familyId: string | null) {
    if (!familyId) return { publicKey: owner.session.publicKeyBase64, body: {} }
    const key = await this.familyKey(owner, familyId)
    return {
      publicKey: key.publicKeyBase64,
      body: { family_id: familyId, key_version: key.keyVersion },
    }
  }

  /** A 409 for a family write can mean the key rotated: it is read again and the write tried once. */
  private async retryAfterRotation<T>(familyId: string | null, write: () => Promise<T>) {
    try {
      return await write()
    } catch (error) {
      if (!familyId || !(error instanceof ApiError) || error.status !== 409) throw error
      await this.reopenFamilyKey(familyId)
      return write()
    }
  }

  /**
   * A family envelope, opened only when its writer is the user or someone whose signing key was
   * verified on this device: the family's public key is no secret, so anyone could seal to it.
   */
  private async openFromFamily(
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

  /** Records `revision` for `id` and tells whether it is at least the highest seen so far. */
  private raise(highest: Map<string, number>, id: string, revision: number): boolean {
    const seen = highest.get(id) ?? 0
    if (revision < seen) return false
    highest.set(id, revision)
    return true
  }

  /** Whether `revision` is still the highest seen for `id`. */
  private isCurrent(highest: Map<string, number>, id: string, revision: number): boolean {
    return (highest.get(id) ?? 0) <= revision
  }

  /** The signed-in user's keys; the maps start over when the account changes. */
  private owner(): Owner {
    const owner = currentOwner()
    if (this.mapsOwner !== owner.userId) {
      this.states.clear()
      this.highestWallet.clear()
      this.highestSnapshot.clear()
      this.mapsOwner = owner.userId
    }
    return owner
  }
}
