import { EnvelopeContextInput, type UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type { UserWallet } from '../domain/model/UserWallet'
import type { WalletRepository } from '../domain/WalletRepository'
import type { WalletDto } from './remote/dto'
import { toUserWallet } from './remote/mappers'
import { walletApi } from './remote/walletApi'

/** What a new wallet starts with: whole rupiah as text (`docs/api-contract.md` §3.3). */
const STARTING_BALANCE = '0'

/** The keys of the signed-in user and their id, the `kid` of every envelope they seal. */
interface Owner {
  session: UnlockedSession
  userId: string
}

/** What a rename needs that the domain model does not carry: the revision and the starting amount. */
interface WalletState {
  revision: number
  /** The starting amount's plaintext, sealed again on every update; null when it did not open. */
  amount: string | null
}

/** Envelope contexts (`docs/api-contract.md` §3.3): a wallet is its own scope. */
const walletContext = (id: string, field: 'name' | 'amount', revision: number) =>
  new EnvelopeContextInput('wallets', id, field, id, revision)
const snapshotContext = (walletId: string, revision: number) =>
  new EnvelopeContextInput('wallet_snapshots', walletId, 'balance', walletId, revision)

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

  /**
   * Every personal wallet with its current balance: the last snapshot's, or the starting balance
   * while there is no snapshot (§4.10). One wallet that does not open comes back with nulls rather
   * than failing the list. A snapshot that cannot be read fails the list, once every request has
   * settled, so that a Retry never runs alongside requests still on their way.
   */
  async getWallets(): Promise<UserWallet[]> {
    const owner = this.owner()

    // A sign-out or another account changes the keys: no further request is made for this read.
    const dtos = await fetchAllPages((page) => {
      checkOwner(owner)
      return walletApi.list(page)
    })
    checkOwner(owner)
    const results = await Promise.allSettled(
      dtos.map(async (dto) => {
        const snapshot = (await walletApi.snapshot(dto.id)).data
        const fresh = this.raise(this.highestWallet, dto.id, dto.revision)
        const [name, amount, snapshotBalance] = await Promise.all([
          fresh ? open(owner, dto.name, walletContext(dto.id, 'name', dto.revision)) : null,
          fresh ? open(owner, dto.amount, walletContext(dto.id, 'amount', dto.revision)) : null,
          snapshot && this.raise(this.highestSnapshot, dto.id, snapshot.revision)
            ? open(owner, snapshot.balance, snapshotContext(dto.id, snapshot.revision))
            : null,
        ])
        // A rename or another read may have seen a newer revision while these were opening: what
        // was opened is then out of date, and is neither kept nor shown.
        const current = fresh && this.isCurrent(this.highestWallet, dto.id, dto.revision)
        if (current) this.states.set(dto.id, { revision: dto.revision, amount })
        if (snapshot) {
          const balance = this.isCurrent(this.highestSnapshot, dto.id, snapshot.revision)
            ? snapshotBalance
            : null
          return toUserWallet(dto, current ? name : null, balance)
        }
        // No snapshot although one was seen before: the server is holding it back, and the
        // starting balance would show an older amount as the current one.
        const balance = current && !this.highestSnapshot.has(dto.id) ? amount : null
        return toUserWallet(dto, current ? name : null, balance)
      }),
    )
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
    return results.map((result) => (result as PromiseFulfilledResult<UserWallet>).value)
  }

  /**
   * Seals the name and the starting balance to the user's own public key, so that the server only
   * ever holds ciphertext, and keeps the plaintext it already knows rather than reading it back.
   * The id is made here because it is part of what the envelopes are sealed for.
   */
  async createWallet(name: string): Promise<UserWallet> {
    const owner = this.owner()
    const id = crypto.randomUUID()
    const [sealedName, sealedAmount] = await Promise.all([
      seal(owner, name, walletContext(id, 'name', 1)),
      seal(owner, STARTING_BALANCE, walletContext(id, 'amount', 1)),
    ])
    // The request takes the access token of whoever is signed in when it goes out: never send
    // ciphertext sealed to another account's key under this one's token.
    checkOwner(owner)
    const created = (await walletApi.create({ id, name: sealedName, amount: sealedAmount })).data
    this.states.set(created.id, { revision: created.revision, amount: STARTING_BALANCE })
    this.raise(this.highestWallet, created.id, created.revision)
    return {
      id: created.id,
      name,
      balance: 0,
      family: false,
      sleeping: false,
      createdAt: new Date().toISOString(),
    }
  }

  /**
   * Both envelopes are bound to the wallet's revision, so a rename seals the starting amount again
   * for the next one. When another device got there first (409), the wallet is read again and the
   * rename is tried once more on top of it.
   */
  async renameWallet(id: string, name: string): Promise<void> {
    const owner = this.owner()
    try {
      await this.rename(owner, id, name)
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      await this.reload(owner, id)
      await this.rename(owner, id, name)
    }
  }

  async setWalletSleeping(id: string, sleeping: boolean): Promise<void> {
    await walletApi.setStatus(id, { status: sleeping ? 'inactive' : 'active' })
  }

  private async rename(owner: Owner, id: string, name: string) {
    const state = this.states.get(id)
    // Without the starting amount's plaintext, renaming would make it unreadable for good.
    if (!state || state.amount === null) throw new Error('The wallet is not open')
    const revision = state.revision + 1
    const [sealedName, sealedAmount] = await Promise.all([
      seal(owner, name, walletContext(id, 'name', revision)),
      seal(owner, state.amount, walletContext(id, 'amount', revision)),
    ])
    checkOwner(owner)
    await walletApi.rename(id, { name: sealedName, amount: sealedAmount, revision })
    this.states.set(id, { revision, amount: state.amount })
    this.raise(this.highestWallet, id, revision)
  }

  /** Reads one wallet's current revision and starting amount again (there is no single-wallet read). */
  private async reload(owner: Owner, id: string) {
    const dtos = await fetchAllPages((page) => {
      checkOwner(owner)
      return walletApi.list(page)
    })
    const dto: WalletDto | undefined = dtos.find((item) => item.id === id)
    if (!dto || !this.raise(this.highestWallet, id, dto.revision)) {
      throw new Error('The wallet changed and could not be read again')
    }
    const amount = await open(owner, dto.amount, walletContext(id, 'amount', dto.revision))
    this.states.set(id, { revision: dto.revision, amount })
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
    const session = keyring.session
    const userId = keyring.userId
    if (!session || !userId || !keyring.isUnlocked) throw new Error('The keys are locked')
    if (this.mapsOwner !== userId) {
      this.states.clear()
      this.highestWallet.clear()
      this.highestSnapshot.clear()
      this.mapsOwner = userId
    }
    return { session, userId }
  }
}

/** A sign-out or another account changes the keys: nothing more is sent for what was started. */
function checkOwner(owner: Owner) {
  if (keyring.session !== owner.session || !keyring.isUnlocked) throw new Error('The keys changed')
}

/** Seals to the user's own public key and signs as them. */
function seal(owner: Owner, plaintext: string, context: EnvelopeContextInput): Promise<string> {
  const { session, userId } = owner
  return uangkuCrypto().sealEnvelope(session, userId, session.publicKeyBase64, context, plaintext)
}

/**
 * The plaintext of one of the user's own envelopes, or null when it does not open: another signer
 * than the user, a signature that does not verify for this exact context, or keys that do not fit.
 * The signing key is the session's, which login proved, never one from a server response.
 */
async function open(
  owner: Owner,
  envelope: string,
  context: EnvelopeContextInput,
): Promise<string | null> {
  try {
    const library = uangkuCrypto()
    if ((await library.envelopeSigner(envelope)) !== owner.userId) return null
    return await library.openEnvelope(
      owner.session,
      envelope,
      context,
      owner.session.signPublicKeyBase64,
    )
  } catch {
    return null
  }
}
