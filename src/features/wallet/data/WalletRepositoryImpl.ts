import { EnvelopeContextInput } from '@uangku/core-crypto'
import {
  FamilyEnvelopes,
  NOTHING,
  UnverifiedWriterError,
  type Opened,
} from '@/core/crypto/familyEnvelopes'
import { keyPins, type KeyPinStore } from '@/core/crypto/keyPins'
import {
  checkOwner,
  currentOwner,
  isOwner,
  open,
  seal,
  type Owner,
} from '@/core/crypto/ownEnvelopes'
import { parseRupiah } from '@/core/common/rupiah'
import { HighestRevisions } from '@/core/cache/HighestRevisions'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type { UserWallet } from '../domain/model/UserWallet'
import type { WalletBalance } from '../domain/model/WalletBalance'
import type { WalletDeletion } from '../domain/model/WalletDeletion'
import type { WalletMember } from '../domain/model/WalletMember'
import type { WalletRepository } from '../domain/WalletRepository'
import type { WalletDto } from './remote/dto'
import { toUserWallet, toWalletDeletion } from './remote/mappers'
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

/** Envelope contexts (`docs/api-contract.md` §3.3): a wallet is its own scope. */
const walletContext = (id: string, field: 'name' | 'amount', revision: number) =>
  new EnvelopeContextInput('wallets', id, field, id, revision)
const snapshotContext = (walletId: string, revision: number) =>
  new EnvelopeContextInput('wallet_snapshots', walletId, 'balance', walletId, revision)

type Open = (envelope: string, context: EnvelopeContextInput) => Promise<Opened>

export class WalletRepositoryImpl implements WalletRepository {
  /** Per wallet id, as last read or written by this page. */
  private readonly states = new Map<string, WalletState>()
  /**
   * The highest revisions seen, per wallet and per wallet's snapshots. A lower one later on is a
   * rollback (the server serving an older, still validly signed version) and does not open.
   */
  private readonly highestWallet = new HighestRevisions('revisions:wallets')
  private readonly highestSnapshot = new HighestRevisions('revisions:snapshots')
  /** The owner these maps describe: another account starts them over. */
  private mapsOwner: string | null = null

  private readonly family: FamilyEnvelopes

  constructor(
    /** Reads the family's current key again into `familyKeyring`. */
    reopenFamilyKey: (familyId: string) => Promise<unknown>,
    pins: KeyPinStore = keyPins,
  ) {
    this.family = new FamilyEnvelopes(reopenFamilyKey, pins)
  }

  /**
   * Every personal wallet with its current balance: the last snapshot's, or the starting balance
   * while there is no snapshot (§4.10). One wallet that does not open comes back with nulls rather
   * than failing the list. A snapshot that cannot be read fails the list, once every request has
   * settled, so that a Retry never runs alongside requests still on their way.
   */
  async getWallets(): Promise<UserWallet[]> {
    const owner = await this.restoredOwner()

    // A sign-out or another account changes the keys: no further request is made for this read.
    const dtos = await this.list(owner)
    return this.openAll(owner, dtos, async (envelope, context) => ({
      text: await open(owner, envelope, context),
    }))
  }

  /**
   * Like `getWallets`, for the family's wallets the user was added to. What another member wrote opens
   * only when their keys are verified on this device (`keyPins`).
   */
  async getFamilyWallets(familyId: string): Promise<UserWallet[]> {
    const owner = await this.restoredOwner()
    const { dtos, key } = await this.listFamily(owner, familyId)
    if (!key) return []
    return this.openAll(owner, dtos, (envelope, context) =>
      this.family.open(owner, key, envelope, context),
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
      const key = await this.family.key(owner, familyId, version)
      if (version == null || key.keyVersion === version) return { dtos, key }
      if (attempt === 2) throw new Error('The family key changed while its wallets were read')
    }
  }

  private async openAll(
    owner: Owner,
    dtos: WalletDto[],
    openEnvelope: Open,
  ): Promise<UserWallet[]> {
    const results = await Promise.allSettled(
      dtos.map(async (dto) => {
        const snapshot = (await walletApi.snapshot(dto.id)).data
        // Another account's revisions are not these.
        checkOwner(owner)
        const fresh = this.highestWallet.raise(dto.id, dto.revision)
        const [openedName, openedAmount, openedBalance] = await Promise.all([
          fresh ? openEnvelope(dto.name, walletContext(dto.id, 'name', dto.revision)) : NOTHING,
          fresh ? openEnvelope(dto.amount, walletContext(dto.id, 'amount', dto.revision)) : NOTHING,
          snapshot && this.highestSnapshot.raise(dto.id, snapshot.revision)
            ? openEnvelope(snapshot.balance, snapshotContext(dto.id, snapshot.revision))
            : NOTHING,
        ])
        checkOwner(owner)
        const name = openedName.text
        const amount = openedAmount.text
        // What opened is signed for its revision.
        if (name !== null || amount !== null) this.highestWallet.prove(dto.id, dto.revision)
        if (snapshot && openedBalance.text !== null) {
          this.highestSnapshot.prove(dto.id, snapshot.revision)
        }
        const unverified = [openedName, openedAmount, openedBalance].some((item) => item.unverified)
        // A rename or another read may have seen a newer revision while these were opening: what
        // was opened is then out of date, and is neither kept nor shown.
        const current = fresh && this.highestWallet.isCurrent(dto.id, dto.revision)
        const familyId = dto.family_id ?? null
        const starting = current ? amount : null
        if (current) this.states.set(dto.id, { familyId, revision: dto.revision, amount })
        if (snapshot) {
          const balance = this.highestSnapshot.isCurrent(dto.id, snapshot.revision)
            ? openedBalance.text
            : null
          return toUserWallet(dto, current ? name : null, balance, starting, unverified)
        }
        // No snapshot although one was seen before: the server is holding it back, and the
        // starting balance would show an older amount as the current one.
        const balance = this.highestSnapshot.has(dto.id) ? null : starting
        return toUserWallet(dto, current ? name : null, balance, starting, unverified)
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
    const created = await this.retryAfterRotation(owner, familyId ?? null, async () => {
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
    if (isOwner(owner)) {
      this.states.set(created.id, {
        familyId: familyId ?? null,
        revision: created.revision,
        amount: STARTING_BALANCE,
      })
      // The one it was sealed for, whatever the answer says.
      this.highestWallet.prove(created.id, 1)
    }
    return {
      id: created.id,
      name,
      balance: 0,
      startingBalance: 0,
      family: familyId !== undefined,
      // Whoever makes a wallet is its admin.
      canManage: true,
      unverified: false,
      sleeping: false,
      canRequestDelete: false,
      deleteRequested: false,
      createdAt: new Date().toISOString(),
    }
  }

  /**
   * Both envelopes are bound to the wallet's revision, so a rename seals the starting amount again
   * for the next one. When another device got there first, or the family rotated its key (409), the
   * wallet is read again and the rename is tried once more on top of it.
   */
  async renameWallet(id: string, name: string): Promise<void> {
    const owner = await this.restoredOwner()
    // Shown from this device's copy, and not read yet since the page loaded.
    if (!this.states.has(id)) await this.reload(owner, id, null)
    try {
      await this.rename(owner, id, name)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      const familyId = this.states.get(id)?.familyId ?? null
      if (familyId) await this.family.reopen(owner, familyId)
      await this.reload(owner, id, familyId)
      await this.rename(owner, id, name)
    }
  }

  async setWalletSleeping(id: string, sleeping: boolean): Promise<void> {
    await walletApi.setStatus(id, { status: sleeping ? 'inactive' : 'active' })
  }

  async requestWalletDeletion(id: string): Promise<void> {
    await walletApi.requestDeletion(id)
  }

  /** There is no single-wallet read, so the list is; nothing in it is opened. */
  async getWalletDeletion(id: string, familyId?: string): Promise<WalletDeletion | null> {
    const dto = (await this.list(this.owner(), familyId)).find((item) => item.id === id)
    return dto ? toWalletDeletion(dto) : null
  }

  async readBalance(id: string, familyId?: string): Promise<WalletBalance> {
    const owner = await this.restoredOwner()
    const read = () => this.currentBalance(owner, id, familyId ?? null)
    // A transaction may store a newer balance while one is being read: that one is read instead. A
    // server that keeps answering with an old one gets no second chance.
    const balance = (await read()) ?? (await read())
    if (!balance) throw new Error('The balance is not open')
    return balance
  }

  /**
   * Null when a newer snapshot than the one answered is known by the time it is open. `ofFamily` is the
   * wallet's family as the caller knows it, for a wallet that was not read here yet.
   */
  private async currentBalance(
    owner: Owner,
    id: string,
    ofFamily: string | null,
  ): Promise<WalletBalance | null> {
    const snapshot = (await walletApi.snapshot(id)).data
    checkOwner(owner)
    if (snapshot) {
      if (!this.highestSnapshot.raise(id, snapshot.revision)) return null
      const familyId = this.states.get(id)?.familyId ?? ofFamily
      const context = snapshotContext(id, snapshot.revision)
      const opened = familyId
        ? await this.openFamilyBalance(owner, familyId, snapshot.balance, context)
        : await open(owner, snapshot.balance, context)
      checkOwner(owner)
      if (opened !== null) this.highestSnapshot.prove(id, snapshot.revision)
      if (!this.highestSnapshot.isCurrent(id, snapshot.revision)) return null
      const amount = parseRupiah(opened)
      if (amount === null) throw new Error('The balance is not open')
      return { amount, familyId, snapshotId: snapshot.id, revision: snapshot.revision }
    }
    // A snapshot seen before is being held back: the starting balance would be an older amount.
    if (this.highestSnapshot.has(id)) return null
    if (!this.states.has(id)) await this.reload(owner, id, ofFamily)
    if (this.highestSnapshot.has(id)) return null
    const { familyId = null, amount: starting = null } = this.states.get(id) ?? {}
    const amount = parseRupiah(starting)
    if (amount === null) throw new Error('The balance is not open')
    return { amount, familyId, snapshotId: null, revision: 0 }
  }

  /** The answer does not say which key version it is sealed to: one that does not open may be new. */
  private async openFamilyBalance(
    owner: Owner,
    familyId: string,
    envelope: string,
    context: EnvelopeContextInput,
  ): Promise<string | null> {
    let opened = await this.family.open(
      owner,
      await this.family.key(owner, familyId),
      envelope,
      context,
    )
    if (opened.text === null && !opened.unverified) {
      const key = await this.family.reopen(owner, familyId)
      opened = await this.family.open(owner, key, envelope, context)
    }
    if (opened.unverified) throw new UnverifiedWriterError()
    return opened.text
  }

  balanceStored(id: string, revision: number) {
    this.highestSnapshot.prove(id, revision)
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
    if (!isOwner(owner)) return
    this.states.set(id, { familyId: state.familyId, revision, amount: state.amount })
    this.highestWallet.prove(id, revision)
  }

  /** Reads one wallet's current revision and starting amount again (there is no single-wallet read). */
  private async reload(owner: Owner, id: string, familyId: string | null) {
    const { dtos, key } = familyId
      ? await this.listFamily(owner, familyId)
      : { dtos: await this.list(owner), key: null }
    const dto: WalletDto | undefined = dtos.find((item) => item.id === id)
    if (!dto || !this.highestWallet.raise(id, dto.revision)) {
      throw new Error('The wallet changed and could not be read again')
    }
    const context = walletContext(id, 'amount', dto.revision)
    const amount = key
      ? (await this.family.open(owner, key, dto.amount, context)).text
      : await open(owner, dto.amount, context)
    checkOwner(owner)
    if (amount !== null) this.highestWallet.prove(id, dto.revision)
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

  /** Whom a write is sealed to, and what the request says about it. */
  private async recipient(owner: Owner, familyId: string | null) {
    if (!familyId) return { publicKey: owner.session.publicKeyBase64, body: {} }
    const key = await this.family.key(owner, familyId)
    return {
      publicKey: key.publicKeyBase64,
      body: { family_id: familyId, key_version: key.keyVersion },
    }
  }

  /** A 409 for a family write can mean the key rotated: it is read again and the write tried once. */
  private async retryAfterRotation<T>(
    owner: Owner,
    familyId: string | null,
    write: () => Promise<T>,
  ) {
    try {
      return await write()
    } catch (error) {
      if (!familyId || !(error instanceof ApiError) || error.status !== 409) throw error
      await this.family.reopen(owner, familyId)
      return write()
    }
  }

  /** Like `owner`, once the revisions seen before a reload are back. */
  private async restoredOwner(): Promise<Owner> {
    const owner = this.owner()
    await Promise.all([this.highestWallet.restore(), this.highestSnapshot.restore()])
    checkOwner(owner)
    return owner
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
