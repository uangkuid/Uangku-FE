import { EnvelopeContextInput } from '@uangku/core-crypto'
import {
  UnverifiedWriterError,
  type FamilyEnvelopes,
  type Opened,
} from '@/core/crypto/familyEnvelopes'
import {
  checkOwner,
  currentOwner,
  isOwner,
  open,
  seal,
  type Owner,
} from '@/core/crypto/ownEnvelopes'
import { HighestRevisions } from '@/core/cache/HighestRevisions'
import { parseRupiah } from '@/core/common/rupiah'
import type { CategoryType } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import {
  recordedTransfer,
  type TransactionChanges,
  type TransactionDraft,
  type Transfer,
  type TransferChanges,
  type TransferDirection,
  type TransferDraft,
  type UserTransaction,
} from '../domain/model/UserTransaction'
import { TransactionError } from '../domain/TransactionError'
import type {
  BeforeSend,
  OnOpened,
  SavedTransaction,
  SavedTransfer,
  TransactionRepository,
} from '../domain/TransactionRepository'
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

/** What a write does to one wallet's balance. */
interface Move {
  walletId: string
  delta: number
}

/** A wallet's next balance as a write carries it, and whom the rest of it is sealed to. */
interface SealedMove {
  body: Omit<BalanceBody, 'key_version'>
  to: Recipient
}

/** The family key's version that a write is sealed to; empty for personal wallets alone. */
type KeyVersion = Pick<BalanceBody, 'key_version'>

type Open = (envelope: string, context: EnvelopeContextInput) => Promise<Opened>

const UNOPENED: OpenedFields = { amount: null, notes: null }

/** How often a write is tried while other writes to the wallet get there first. */
const ATTEMPTS = 3

/** Transactions whose fields are opened side by side: enough to keep every core busy. */
const OPENED_AT_ONCE = 32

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
  private readonly highest = new HighestRevisions('revisions:transactions')
  /** The family of each wallet whose family transactions were read. */
  private readonly families = new Map<string, string>()
  private mapsOwner: string | null = null

  constructor(
    private readonly balances: Balances,
    private readonly family: FamilyEnvelopes,
  ) {}

  async getTransactions(from: string, to: string, onOpened?: OnOpened): Promise<UserTransaction[]> {
    const owner = this.owner()
    await this.highest.restore()
    const openOwn: Open = async (envelope, context) => ({
      text: await open(owner, envelope, context),
    })
    for (let attempt = 1; ; attempt++) {
      // What the user recorded in family wallets is read with the family's.
      const dtos = (await this.list(owner, { from, to })).filter((dto) => !dto.wallet.family_id)
      const { found, complete } = await this.openAll(owner, dtos, openOwn, onOpened)
      if (complete || attempt === 2) return found
    }
  }

  async getFamilyTransactions(
    familyId: string,
    from: string,
    to: string,
    onOpened?: OnOpened,
  ): Promise<UserTransaction[]> {
    const owner = this.owner()
    await this.highest.restore()
    for (let attempt = 1; ; attempt++) {
      // The list must not hold another family's, whatever the server answers.
      const dtos = (await this.list(owner, { from, to, familyId })).filter(
        (dto) => dto.wallet.family_id === familyId,
      )
      if (!dtos.length) return []
      for (const { wallet } of dtos) this.families.set(wallet.id, familyId)
      const key = await this.family.key(owner, familyId, dtos[0]!.wallet.key_version)
      const { found, complete } = await this.openAll(
        owner,
        dtos,
        (envelope, context) => this.family.open(owner, key, envelope, context),
        onOpened,
      )
      // A rotation can commit between two pages, or between the list and the key. Neither version
      // opens the other's envelopes, so the list is then read once more.
      const fits =
        !key.isDestroyed && dtos.every(({ wallet }) => wallet.key_version === key.keyVersion)
      if (fits && (complete || attempt === 2)) return found
      if (attempt === 2) throw new Error('The family key changed while its transactions were read')
    }
  }

  async record(draft: TransactionDraft, beforeSend?: BeforeSend): Promise<SavedTransaction> {
    const owner = this.owner()
    const { id, walletId } = draft
    const delta = signed(draft.type, draft.amount)
    const { balance, familyId } = await this.withBalance(
      owner,
      walletId,
      delta,
      async (body, to) => {
        const envelopes = await this.sealFields(owner, to, id, walletId, 1, draft)
        await beforeSend?.()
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
    this.stored(owner, id, 1)
    const { categoryId, categoryName, subCategory, amount, notes, date, type } = draft
    return {
      transaction: {
        id,
        walletId,
        type,
        transfer: null,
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
    this.stored(owner, id, revision)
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

  async recordTransfer(draft: TransferDraft, beforeSend?: BeforeSend): Promise<SavedTransfer> {
    const owner = this.owner()
    const { id, amount, date } = draft
    const moves = {
      out: { walletId: draft.out.walletId, delta: -amount },
      in: { walletId: draft.in.walletId, delta: amount },
    }
    const saved = await this.withBalances(owner, moves, async (sealed, version) => {
      const side = async (direction: TransferDirection) => {
        const { transactionId, walletId } = draft[direction]
        const { body, to } = sealed[direction]
        const envelopes = await this.sealFields(owner, to, transactionId, walletId, 1, draft)
        return { transaction_id: transactionId, wallet: walletId, ...envelopes, ...body }
      }
      const sides = await bothSides(side)
      await beforeSend?.()
      checkOwner(owner)
      try {
        await transactionApi.createTransfer({
          transfer_id: id,
          transaction_date: date,
          ...version,
          ...sides,
        })
      } catch (error) {
        // As in `record`: any of the ids taken means that an earlier try got through.
        const ids = ['transfer_id', 'out.transaction_id', 'in.transaction_id']
        if (error instanceof ApiError && ids.some((field) => fieldOf(error, field))) {
          throw new TransactionError('alreadySaved')
        }
        throw error
      }
    })
    this.stored(owner, draft.out.transactionId, 1)
    this.stored(owner, draft.in.transactionId, 1)
    const family = { out: saved.out.familyId !== null, in: saved.in.familyId !== null }
    const recorded = recordedTransfer(draft, family, owner.userId)
    return {
      out: { transaction: recorded.out, balance: saved.out.balance },
      in: { transaction: recorded.in, balance: saved.in.balance },
    }
  }

  async updateTransfer(stored: Transfer, changes: TransferChanges): Promise<SavedTransfer> {
    const owner = this.owner()
    const { amount, notes, date } = changes
    // Each side from its own amount: only the clients that sealed them made the two the same.
    const moves = {
      out: { walletId: stored.out.walletId, delta: openedTransfer(stored.out) - amount },
      in: { walletId: stored.in.walletId, delta: amount - openedTransfer(stored.in) },
    }
    const saved = await this.withBalances(owner, moves, async (sealed, version) => {
      // A rotation raises the revision of a family's side alone, so the two can differ.
      const sides = await bothSides(async (direction) => {
        const { id, walletId, revision: before } = stored[direction]
        const { body, to } = sealed[direction]
        const revision = before + 1
        const envelopes = await this.sealFields(owner, to, id, walletId, revision, changes)
        return { wallet: walletId, revision, ...envelopes, ...body }
      })
      checkOwner(owner)
      await asChanged(() =>
        transactionApi.updateTransfer(transferId(stored), {
          transaction_date: date,
          ...version,
          ...sides,
        }),
      )
    })
    const outcome = (direction: TransferDirection): SavedTransaction => {
      const revision = stored[direction].revision + 1
      this.stored(owner, stored[direction].id, revision)
      return {
        transaction: { ...stored[direction], amount, notes, date, revision },
        balance: saved[direction].balance,
      }
    }
    return { out: outcome('out'), in: outcome('in') }
  }

  async removeTransfer(stored: Transfer): Promise<Record<TransferDirection, number>> {
    const owner = this.owner()
    const moves = {
      out: { walletId: stored.out.walletId, delta: openedTransfer(stored.out) },
      in: { walletId: stored.in.walletId, delta: -openedTransfer(stored.in) },
    }
    const saved = await this.withBalances(owner, moves, async (sealed, version) => {
      // Unlike `remove` it names the revisions, so the backend itself refuses a stale amount.
      const side = (direction: TransferDirection) => {
        const { walletId, revision } = stored[direction]
        return { wallet: walletId, revision, ...sealed[direction].body }
      }
      await asChanged(() =>
        transactionApi.removeTransfer(transferId(stored), {
          ...version,
          out: side('out'),
          in: side('in'),
        }),
      )
    })
    return { out: saved.out.balance, in: saved.in.balance }
  }

  /** `withBalances` for one wallet. */
  private async withBalance(
    owner: Owner,
    walletId: string,
    delta: number,
    send: (body: BalanceBody, to: Recipient) => Promise<unknown>,
  ): Promise<{ balance: number; familyId: string | null }> {
    const { only } = await this.withBalances(
      owner,
      { only: { walletId, delta } },
      (sealed, version) => send({ ...sealed.only.body, ...version }, sealed.only.to),
    )
    return only
  }

  /**
   * Sends a write with the balance it leaves each wallet with, sealed to the same key as the rest of
   * what it holds there. The snapshots named are locks: when another write got to any of the wallets
   * first, all the balances are read and worked out again. So they are when the family rotated its
   * key, which the write names the version of.
   */
  private async withBalances<Name extends string>(
    owner: Owner,
    moves: Record<Name, Move>,
    send: (sealed: Record<Name, SealedMove>, version: KeyVersion) => Promise<unknown>,
  ): Promise<Record<Name, { balance: number; familyId: string | null }>> {
    const names = Object.keys(moves) as Name[]
    const each = <Value>(value: (name: Name, index: number) => Value) =>
      Object.fromEntries(names.map((name, index) => [name, value(name, index)])) as Record<
        Name,
        Value
      >
    for (let attempt = 1; ; attempt++) {
      const read = await Promise.all(names.map((name) => this.readBalance(moves[name].walletId)))
      const wallets = each((name, index) => {
        const { walletId, delta } = moves[name]
        const { amount, familyId, snapshotId, revision } = read[index]!
        const next = amount + delta
        if (!Number.isSafeInteger(next)) throw new TransactionError('tooLarge')
        return { walletId, next, familyId, snapshotId, revision: revision + 1 }
      })
      // One key for all of them: a write names a single version, and a user has a single family.
      const familyIds = new Set(read.flatMap(({ familyId }) => familyId ?? []))
      if (familyIds.size > 1) throw new Error('The wallets belong to different families')
      const [familyId = null] = familyIds
      const key = familyId ? await this.family.key(owner, familyId) : null
      // Taken at once: a rotation from this tab destroys the key while this is on its way.
      const familyKey = key?.publicKeyBase64
      const version = key ? { key_version: key.keyVersion } : {}
      const recipients = each((name) => ({
        familyId: wallets[name].familyId,
        publicKey: wallets[name].familyId && familyKey ? familyKey : owner.session.publicKeyBase64,
      }))
      const balances = await Promise.all(
        names.map((name) => {
          const { walletId, next, revision } = wallets[name]
          const context = new EnvelopeContextInput(
            'wallet_snapshots',
            walletId,
            'balance',
            walletId,
            revision,
          )
          return seal(owner, String(next), context, recipients[name].publicKey)
        }),
      )
      const sealed = each((name, index) => ({
        body: { snapshot_id: wallets[name].snapshotId, balance: balances[index]! },
        to: recipients[name],
      }))
      // Never send what was sealed with one account's keys under another one's token.
      checkOwner(owner)
      try {
        await send(sealed, version)
        if (isOwner(owner)) {
          for (const name of names)
            this.balances.stored(moves[name].walletId, wallets[name].revision)
        }
        return each((name) => ({ balance: wallets[name].next, familyId: wallets[name].familyId }))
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
  private async openAll(
    owner: Owner,
    dtos: TransactionDto[],
    openEnvelope: Open,
    onOpened?: OnOpened,
  ) {
    let next = 0
    let done = 0
    const opened: OpenedFields[] = []
    onOpened?.(done, dtos.length)
    // All at once they would all be done at the end, and `onOpened` had nothing to tell before.
    const openNext = async () => {
      while (next < dtos.length) {
        checkOwner(owner)
        const index = next++
        opened[index] = await this.openFields(dtos[index]!, openEnvelope)
        onOpened?.(++done, dtos.length)
      }
    }
    await Promise.all(Array.from({ length: OPENED_AT_ONCE }, openNext))
    // Another account's revisions are not these.
    checkOwner(owner)
    // What opened is signed for its revision.
    dtos.forEach((dto, index) => {
      if (opened[index]!.amount !== null) this.highest.prove(dto.id, dto.revision)
    })
    const current = dtos.map((dto) => this.highest.isCurrent(dto.id, dto.revision))
    return {
      found: dtos.map((dto, index) =>
        toUserTransaction(dto, current[index] ? opened[index]! : UNOPENED),
      ),
      complete: !current.includes(false),
    }
  }

  private async openFields(dto: TransactionDto, openEnvelope: Open): Promise<OpenedFields> {
    if (!this.highest.raise(dto.id, dto.revision)) return UNOPENED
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

  /** The user has just made this revision. */
  private stored(owner: Owner, id: string, revision: number) {
    if (isOwner(owner)) this.highest.prove(id, revision)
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

/** Makes both sides of a transfer's request. */
async function bothSides<Side>(make: (direction: TransferDirection) => Promise<Side>) {
  const [out, into] = await Promise.all([make('out'), make('in')])
  return { out, in: into }
}

function transferId({ out }: Transfer): string {
  if (!out.transfer) throw new Error('The transaction is no transfer')
  return out.transfer.id
}

/** The amount of one side of a transfer; one that did not open can be neither changed nor undone. */
function openedTransfer({ transfer, amount }: UserTransaction): number {
  if (!transfer || amount === null) throw new Error('The transfer is not open')
  return amount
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
