import { EnvelopeContextInput } from '@uangku/core-crypto'
import {
  UnverifiedWriterError,
  type FamilyEnvelopes,
  type Opened,
} from '@/core/crypto/familyEnvelopes'
import { checkOwner, currentOwner, open, seal, type Owner } from '@/core/crypto/ownEnvelopes'
import { parseRupiah } from '@/core/common/rupiah'
import type { CategoryType } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type {
  TransactionChanges,
  TransactionDraft,
  UserTransaction,
} from '../domain/model/UserTransaction'
import { TransactionError } from '../domain/TransactionError'
import type { SavedTransaction, TransactionRepository } from '../domain/TransactionRepository'
import type { BalanceBody, TransactionDto } from './remote/dto'
import { toUserTransaction, type OpenedFields } from './remote/mappers'
import {
  TRANSACTION_PAGE_SIZE,
  transactionApi,
  type TransactionQuery,
} from './remote/transactionApi'

/** The wallets' running balances, which the wallet feature reads and keeps the revisions of. */
export interface Balances {
  /** `familyId` tells whose key opens it, for a wallet that the wallet feature may not have read yet. */
  read(
    walletId: string,
    familyId?: string,
  ): Promise<{
    amount: number
    /** Null for a personal wallet. */
    familyId: string | null
    snapshotId: string | null
    revision: number
  }>
  /** A snapshot with this number was stored: an older one no longer opens. */
  stored(walletId: string, revision: number): void
}

/** Whom a write is sealed to. */
interface Recipient {
  /** Null for a personal wallet. */
  familyId: string | null
  publicKey: string
}

type Open = (envelope: string, context: EnvelopeContextInput) => Promise<Opened>

const UNOPENED: OpenedFields = { amount: null, notes: null }

/** How often a write is tried while other writes to the wallet get there first. */
const ATTEMPTS = 3

/** Envelope contexts (`docs/api-contract.md` §3.3): a transaction's scope is its wallet. */
const transactionContext = (
  id: string,
  field: 'amount' | 'note',
  walletId: string,
  revision: number,
) => new EnvelopeContextInput('transactions', id, field, walletId, revision)

const signed = (type: CategoryType, amount: number) => (type === 'income' ? amount : -amount)

export class TransactionRepositoryImpl implements TransactionRepository {
  /** The highest revision seen per transaction: a lower one later on is a rollback. */
  private readonly highest = new Map<string, number>()
  /** The family of each wallet whose family transactions were read. */
  private readonly families = new Map<string, string>()
  private mapsOwner: string | null = null

  constructor(
    private readonly balances: Balances,
    private readonly family: FamilyEnvelopes,
  ) {}

  async getTransactions(from: string, to: string): Promise<UserTransaction[]> {
    const owner = this.owner()
    const openOwn: Open = async (envelope, context) => ({
      text: await open(owner, envelope, context),
    })
    for (let attempt = 1; ; attempt++) {
      // What the user recorded in family wallets is read with the family's.
      const dtos = (await this.list(owner, { from, to })).filter((dto) => !dto.wallet.family_id)
      const { found, complete } = await this.openAll(dtos, openOwn)
      if (complete || attempt === 2) return found
    }
  }

  async getFamilyTransactions(
    familyId: string,
    from: string,
    to: string,
  ): Promise<UserTransaction[]> {
    const owner = this.owner()
    for (let attempt = 1; ; attempt++) {
      // The list must not hold another family's, whatever the server answers.
      const dtos = (await this.list(owner, { from, to, familyId })).filter(
        (dto) => dto.wallet.family_id === familyId,
      )
      if (!dtos.length) return []
      for (const { wallet } of dtos) this.families.set(wallet.id, familyId)
      const key = await this.family.key(owner, familyId, dtos[0]!.wallet.key_version)
      const { found, complete } = await this.openAll(dtos, (envelope, context) =>
        this.family.open(owner, key, envelope, context),
      )
      // A rotation can commit between two pages, or between the list and the key. Neither version
      // opens the other's envelopes, so the list is then read once more.
      const fits =
        !key.isDestroyed && dtos.every(({ wallet }) => wallet.key_version === key.keyVersion)
      if (fits && (complete || attempt === 2)) return found
      if (attempt === 2) throw new Error('The family key changed while its transactions were read')
    }
  }

  async record(draft: TransactionDraft): Promise<SavedTransaction> {
    const owner = this.owner()
    const { id, walletId } = draft
    const delta = signed(draft.type, draft.amount)
    const { balance, familyId } = await this.withBalance(
      owner,
      walletId,
      delta,
      async (body, to) => {
        const envelopes = await this.sealFields(owner, to, id, walletId, 1, draft)
        checkOwner(owner)
        try {
          await transactionApi.create({
            transaction_id: id,
            wallet: walletId,
            category: draft.categoryId,
            transaction_type: draft.typeId,
            transaction_date: draft.date,
            sub_category_id: draft.subCategory?.id ?? null,
            ...(to.familyId && { family_id: to.familyId }),
            ...envelopes,
            ...body,
          })
        } catch (error) {
          // The id is random: when it is taken, an earlier try of this draft got through.
          if (error instanceof ApiError && fieldOf(error, 'transaction_id')) {
            throw new TransactionError('alreadySaved')
          }
          throw error
        }
      },
    )
    this.raise(id, 1)
    const { categoryId, categoryName, subCategory, amount, notes, date, type } = draft
    return {
      transaction: {
        id,
        walletId,
        type,
        categoryId,
        categoryName,
        subCategory,
        amount,
        notes,
        date,
        revision: 1,
        family: familyId !== null,
        recordedBy: owner.userId,
        recordedAt: new Date().toISOString(),
        unverified: false,
      },
      balance,
    }
  }

  async update(stored: UserTransaction, changes: TransactionChanges): Promise<SavedTransaction> {
    const owner = this.owner()
    const { id, walletId } = stored
    const before = openedAmount(stored)
    const revision = stored.revision + 1
    const subCategoryId = changes.subCategory?.id ?? null
    // Another member's own subcategory is not shown here, and stays when nothing is sent. It belongs
    // to its category, though: it goes with that.
    const newSubCategory =
      subCategoryId !== (stored.subCategory?.id ?? null) || changes.categoryId !== stored.categoryId
    // `revision` makes the backend refuse this when the stored amount is no longer `before`.
    const delta = signed(stored.type!, changes.amount) - before
    const { balance } = await this.withBalance(owner, walletId, delta, async (body, to) => {
      const envelopes = await this.sealFields(owner, to, id, walletId, revision, changes)
      checkOwner(owner)
      await asChanged(() =>
        transactionApi.update(id, {
          wallet: walletId,
          category: changes.categoryId,
          revision,
          transaction_date: changes.date,
          ...(newSubCategory && { sub_category_id: subCategoryId }),
          ...envelopes,
          ...body,
        }),
      )
    })
    this.raise(id, revision)
    return { transaction: { ...stored, ...changes, revision }, balance }
  }

  async remove(stored: UserTransaction): Promise<number> {
    const owner = this.owner()
    const { id, walletId, date } = stored
    const delta = -openedAmount(stored)
    const { balance } = await this.withBalance(owner, walletId, delta, async (body, to) => {
      // A deletion names no revision, so a stale amount would leave a wrong balance. It is checked
      // after the snapshot was read: a change made later adds a snapshot, and the backend refuses.
      const familyId = to.familyId ?? undefined
      const found = await this.list(owner, { from: date, to: date, walletId, familyId })
      if (found.find((dto) => dto.id === id)?.revision !== stored.revision) {
        throw new TransactionError('changed')
      }
      await asChanged(() => transactionApi.remove(id, { wallet: walletId, ...body }))
    })
    return balance
  }

  /**
   * Sends a write with the balance it leaves the wallet with, both sealed to the same key. The
   * snapshot named is a lock: when another write got there first, the balance is read and worked out
   * again. So it is when the family rotated its key, which the write names the version of.
   */
  private async withBalance(
    owner: Owner,
    walletId: string,
    delta: number,
    send: (body: BalanceBody, to: Recipient) => Promise<unknown>,
  ): Promise<{ balance: number; familyId: string | null }> {
    for (let attempt = 1; ; attempt++) {
      const current = await this.readBalance(walletId)
      const next = current.amount + delta
      if (!Number.isSafeInteger(next)) throw new TransactionError('tooLarge')
      const { familyId } = current
      const key = familyId ? await this.family.key(owner, familyId) : null
      // Taken at once: a rotation from this tab destroys the key while this is on its way.
      const to = { familyId, publicKey: key?.publicKeyBase64 ?? owner.session.publicKeyBase64 }
      const version = key && { key_version: key.keyVersion }
      const revision = current.revision + 1
      const context = new EnvelopeContextInput(
        'wallet_snapshots',
        walletId,
        'balance',
        walletId,
        revision,
      )
      const balance = await seal(owner, String(next), context, to.publicKey)
      // Never send what was sealed with one account's keys under another one's token.
      checkOwner(owner)
      try {
        await send({ snapshot_id: current.snapshotId, balance, ...version }, to)
        this.balances.stored(walletId, revision)
        return { balance: next, familyId }
      } catch (error) {
        const rotated = familyId !== null && isRotated(error)
        if (!rotated && !isStaleSnapshot(error)) throw error
        if (attempt === ATTEMPTS) throw new TransactionError('busy')
        if (rotated) await this.family.reopen(owner, familyId)
      }
    }
  }

  private async readBalance(walletId: string) {
    try {
      return await this.balances.read(walletId, this.families.get(walletId))
    } catch (error) {
      if (error instanceof UnverifiedWriterError) throw new TransactionError('unverified')
      throw error
    }
  }

  private async sealFields(
    owner: Owner,
    { publicKey }: Recipient,
    id: string,
    walletId: string,
    revision: number,
    { amount, notes }: { amount: number; notes: string },
  ) {
    const sealField = (field: 'amount' | 'note', text: string) =>
      seal(owner, text, transactionContext(id, field, walletId, revision), publicKey)
    const [sealedAmount, description] = await Promise.all([
      sealField('amount', String(amount)),
      notes ? sealField('note', notes) : null,
    ])
    return { amount: sealedAmount, description }
  }

  /**
   * Opens a list. A change or another read may have seen a newer revision of one meanwhile: it comes
   * back unopened, and the list is not `complete`. Reading once more tells that from a server that
   * keeps serving an old one.
   */
  private async openAll(dtos: TransactionDto[], openEnvelope: Open) {
    const opened = await Promise.all(dtos.map((dto) => this.openFields(dto, openEnvelope)))
    const current = dtos.map((dto) => this.isCurrent(dto.id, dto.revision))
    return {
      found: dtos.map((dto, index) =>
        toUserTransaction(dto, current[index] ? opened[index]! : UNOPENED),
      ),
      complete: !current.includes(false),
    }
  }

  private async openFields(dto: TransactionDto, openEnvelope: Open): Promise<OpenedFields> {
    if (!this.raise(dto.id, dto.revision)) return UNOPENED
    const context = (field: 'amount' | 'note') =>
      transactionContext(dto.id, field, dto.wallet.id, dto.revision)
    const [amount, note]: Opened[] = await Promise.all([
      openEnvelope(dto.amount, context('amount')),
      dto.note ? openEnvelope(dto.note, context('note')) : { text: '' },
    ])
    return {
      amount: parseRupiah(amount!.text),
      notes: note!.text,
      unverified: !!(amount!.unverified || note!.unverified),
    }
  }

  private async list(owner: Owner, query: TransactionQuery): Promise<TransactionDto[]> {
    const dtos = await fetchAllPages((page) => {
      checkOwner(owner)
      return transactionApi.list(query, page)
    }, TRANSACTION_PAGE_SIZE)
    checkOwner(owner)
    return dtos
  }

  /** Records `revision` for `id` and tells whether it is at least the highest seen so far. */
  private raise(id: string, revision: number): boolean {
    if (!this.isCurrent(id, revision)) return false
    this.highest.set(id, revision)
    return true
  }

  private isCurrent(id: string, revision: number): boolean {
    return revision >= (this.highest.get(id) ?? 0)
  }

  /** The signed-in user's keys; the maps start over when the account changes. */
  private owner(): Owner {
    const owner = currentOwner()
    if (this.mapsOwner !== owner.userId) {
      this.highest.clear()
      this.families.clear()
      this.mapsOwner = owner.userId
    }
    return owner
  }
}

/** What the transaction did to the balance; one that did not open cannot be undone. */
function openedAmount({ type, amount }: UserTransaction): number {
  if (type === null || amount === null) throw new Error('The transaction is not open')
  return signed(type, amount)
}

function fieldOf(error: ApiError, field: string): boolean {
  return (
    error.status === 400 &&
    typeof error.data === 'object' &&
    error.data !== null &&
    field in error.data
  )
}

/** The backend has no code for it: a 400 without field errors whose message names the snapshot. */
function isStaleSnapshot(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 400 &&
    !error.data &&
    /snapshot/i.test(error.message)
  )
}

/** A 409 that names the family key's version: it was rotated, and the write is sealed to the old one. */
function isRotated(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    typeof error.data === 'object' &&
    error.data !== null &&
    'key_version' in error.data
  )
}

/** A newer revision (409), or a transaction that is gone (400 without field errors). */
async function asChanged(send: () => Promise<unknown>) {
  try {
    await send()
  } catch (error) {
    if (!(error instanceof ApiError) || isStaleSnapshot(error) || isRotated(error)) throw error
    if (error.status === 409 || (error.status === 400 && !error.data)) {
      throw new TransactionError('changed')
    }
    throw error
  }
}
