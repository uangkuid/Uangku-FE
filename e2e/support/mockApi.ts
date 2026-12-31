import { expect, type Page } from '@playwright/test'
import { EnvelopeContextInput, UangkuCrypto, type UnlockedSession } from '@uangku/core-crypto'

/**
 * A fake Orata backend for the e2e tests, served with `page.route`, so CI needs no server or
 * database. The account's keys are made with the real crypto library, so the browser runs the real
 * login derivation, unwraps real private keys and verifies
 * real envelope v3 signatures. Ids are UUIDs, as envelope contexts require.
 */
export const ACCOUNT = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Orata',
  email: 'orata@email.com',
  password: 'example-password',
}

/** The id the fake backend gives an account made by sign-up. */
export const NEW_ACCOUNT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

/**
 * The library refuses fewer than 600 000 PBKDF2 rounds (a server cannot downgrade the derivation),
 * so the fake account uses the real count too.
 */
const ITERATIONS = 600_000

interface Keys {
  secretKey: string
  salt: string
  authKey: string
  publicKey: string
  wrappedPrivateKey: string
  signPublicKey: string
  wrappedSignPrivateKey: string
  /** Kept open (in this worker only) to seal and sign the account's wallets, as the app would. */
  session: UnlockedSession
}

let keys: Promise<Keys> | null = null

/** The Secret Key the fake account already has; `null` lets the library make a new one. */
let accountSecretKey: string | null = null

/**
 * Remakes the fake account around `secretKey`. It lasts for the worker, so a test that sets a key sets
 * `null` again when it ends.
 */
export function setAccountSecretKey(secretKey: string | null): void {
  accountSecretKey = secretKey
  keys = null
  sealedWallets = null
  sealedTransactions = null
}

/** The account's keys, made once per worker. */
export function accountKeys(): Promise<Keys> {
  keys ??= (async () => {
    const registration = await new UangkuCrypto().prepareRegistration(
      ACCOUNT.password,
      accountSecretKey,
      ITERATIONS,
    )
    return {
      secretKey: registration.secretKey,
      salt: registration.saltBase64,
      authKey: registration.authKey,
      publicKey: registration.publicKeyBase64,
      wrappedPrivateKey: registration.wrappedPrivateKeyBase64,
      signPublicKey: registration.signPublicKeyBase64,
      wrappedSignPrivateKey: registration.wrappedSignPrivateKeyBase64,
      session: registration.session,
    }
  })()
  return keys
}

/** A dot, as a `data:` URL: the built app's Content-Security-Policy lets it load. */
const ICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

export const CATEGORIES = [
  ...['Salary', 'Bonus', 'Investment', 'Other Income'].map((name) => ['Income', name]),
  ...[
    'Beauty',
    'Bills',
    'Education',
    'Entertainment',
    'Food',
    'Health',
    'Others',
    'Shopping',
    'Transportation',
  ].map((name) => ['Spending', name]),
].map(([type, name], index) => ({
  id: `category-${index}`,
  name,
  icon: ICON,
  transaction_types: { id: `type-${type}`, name: type },
}))

/** The account's subcategories, by the name of their category. */
const SUB_CATEGORIES: Record<string, string[]> = { Food: ['Coffee', 'Groceries'] }

/** The account's personal wallets, in plaintext. `balance` null: no transaction yet. */
export const CASH_ID = '11111111-1111-4111-8111-111111111111'
export const JAGO_ID = '22222222-2222-4222-8222-222222222222'

export const WALLETS = [
  {
    id: JAGO_ID,
    name: 'Bank Jago',
    amount: '500000',
    balance: null,
    created_at: '2026-11-02T09:00:00+07:00',
  },
  {
    id: CASH_ID,
    name: 'Cash',
    amount: '0',
    balance: '1250000',
    created_at: '2026-11-01T09:00:00+07:00',
  },
]

/** The device's date, as the app writes it. */
export function isoToday() {
  const now = new Date()
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** What the account recorded today, all in the Cash wallet, in plaintext. */
const TRANSACTIONS = [
  { type: 'Income', category: 'Salary', amount: '2500000', note: 'December salary' },
  { type: 'Spending', category: 'Others', amount: '500000', note: 'Bitcoin' },
  { type: 'Spending', category: 'Food', amount: '45000', note: 'Warteg' },
].map((transaction, index) => ({
  ...transaction,
  id: `33333333-3333-4333-8333-33333333333${index}`,
}))

type Fields = Record<string, unknown>

/** A transaction as `GET /transaction` lists it. */
function transactionRecord(fields: Fields & { category: string; type: string }) {
  const { category, type, ...rest } = fields
  const known = CATEGORIES.find(({ id }) => id === category)!
  return {
    ...rest,
    categories: { id: known.id, name: known.name, icon: null },
    transaction_type: { id: `type-${type}`, name: type },
    wallet: { id: CASH_ID, name: 'sealed', family_id: null, key_version: null },
    recorded_by: ACCOUNT.id,
    created_at: '2026-12-01T09:00:00+07:00',
    transfer: null,
  } as Fields
}

/** Its id is made of the category's id and its own name. */
function subCategoryRecord(id: unknown) {
  return id ? { id, name: String(id).split('-').pop() } : null
}

let sealedTransactions: Promise<Fields[]> | null = null

/** The transactions as the backend keeps them: sealed in the scope of their wallet, revision 1. */
function transactionRecords() {
  sealedTransactions ??= (async () => {
    const { publicKey, session } = await accountKeys()
    const crypto = new UangkuCrypto()
    const seal = (plaintext: string, id: string, field: string) =>
      crypto.sealEnvelope(
        session,
        ACCOUNT.id,
        publicKey,
        new EnvelopeContextInput('transactions', id, field, CASH_ID, 1),
        plaintext,
      )
    return Promise.all(
      TRANSACTIONS.map(async ({ id, type, category, amount, note }) =>
        transactionRecord({
          id,
          type,
          category: CATEGORIES.find(
            (item) => item.name === category && item.transaction_types.name === type,
          )!.id,
          amount: await seal(amount, id, 'amount'),
          note: await seal(note, id, 'note'),
          transaction_date: isoToday(),
          revision: 1,
          sub_categories: null,
        }),
      ),
    )
  })()
  return sealedTransactions
}

let sealedWallets: Promise<{ list: object[]; snapshots: Record<string, object | null> }> | null =
  null

/**
 * The wallets as the backend keeps them: envelopes v3 sealed to the account's public key and signed
 * by the account, for revision 1 (a snapshot for its number, also 1).
 */
function walletRecords() {
  sealedWallets ??= (async () => {
    const { publicKey, session } = await accountKeys()
    const crypto = new UangkuCrypto()
    const seal = (plaintext: string, table: string, id: string, field: string) =>
      crypto.sealEnvelope(
        session,
        ACCOUNT.id,
        publicKey,
        new EnvelopeContextInput(table, id, field, id, 1),
        plaintext,
      )
    const list = []
    const snapshots: Record<string, object | null> = {}
    for (const wallet of WALLETS) {
      list.push({
        id: wallet.id,
        name: await seal(wallet.name, 'wallets', wallet.id, 'name'),
        amount: await seal(wallet.amount, 'wallets', wallet.id, 'amount'),
        revision: 1,
        type: 'personal',
        status: 'active',
        created_at: wallet.created_at,
        updated_at: wallet.created_at,
      })
      snapshots[wallet.id] = wallet.balance && {
        id: `snapshot-${wallet.id}`,
        wallet: wallet.id,
        wallet_transaction: `transaction-${wallet.id}`,
        balance: await seal(wallet.balance, 'wallet_snapshots', wallet.id, 'balance'),
        revision: 1,
      }
    }
    return { list, snapshots }
  })()
  return sealedWallets
}

/** The code the fake backend "emails" during sign-up. */
/** The family a signed-in test account belongs to, when a test asks for one. */
export const FAMILY = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', role: 'Member' as const }

export const SIGN_UP_CODE = '123456'

export interface FakeBackend {
  /** Whether the browser holds a refresh cookie: a session that survives a reload. */
  hasSession: boolean
  logins: number
  /** The bodies of the sign-up requests that created an account. */
  registrations: Record<string, unknown>[]
  /** The bodies of `POST /wallet`. */
  createdWallets: Record<string, unknown>[]
  /** The bodies of `POST /transaction`. */
  createdTransactions: Record<string, unknown>[]
  /** The next `POST /transaction` is stored, and its answer does not arrive. */
  losesNextAnswer: boolean
  /** The bodies of `POST /transaction/transfer`. */
  createdTransfers: Record<string, unknown>[]
  /** The bodies of `POST /family`. */
  createdFamilies: Record<string, unknown>[]
  /** The bodies of `POST /family/join`. */
  joins: Record<string, unknown>[]
  /** The bodies of `POST /auth/change-password`, the ones refused for a wrong code too. */
  passwordChanges: Record<string, unknown>[]
  /** The bodies of `POST /auth/pin`, the ones refused for a wrong code too. */
  createdPins: Record<string, unknown>[]
  /** The devices that unlock with the PIN: the server's secret of each, by id. */
  pinDevices: Map<string, string>
  /** The account's passkeys, by credential id. */
  passkeys: Map<string, FakePasskey>
  /** Whether `GET /user` counts them. Without a count the app never offers one after a sign-in. */
  countsPasskeys: boolean
  /** The content type of each `POST /user/avatar`. WebKit does not show Playwright a file's bytes. */
  avatarUploads: { contentType: string }[]
  /** What `GET /user` says about the account's family: none unless a test signs in with one. */
  family: { id: string; role: 'Owner' | 'Admin' | 'Member' } | null
  /** What `GET /user/sessions` answers, this device first; signing one out takes it away. */
  devices: FakeDevice[]
}

export interface FakePasskey {
  name: string
  addedAt: string
  /** The account's keys sealed for it. */
  keys: { passkey_wrapped_private_key: string; passkey_wrapped_sign_private_key: string }
}

export interface FakeDevice {
  id: string
  device_name: string | null
  device_type: 'phone' | 'tablet' | 'computer' | null
  is_current: boolean
  signed_in_at: string
  last_active_at: string
}

/** This browser and two others, one of which was last used long ago. */
function signedInDevices(): FakeDevice[] {
  const signedIn = '2026-12-02T09:00:00+07:00'
  const device = (
    id: string,
    name: string,
    type: FakeDevice['device_type'],
    lastActive: string,
  ): FakeDevice => ({
    id,
    device_name: name,
    device_type: type,
    is_current: false,
    signed_in_at: signedIn,
    last_active_at: lastActive,
  })
  return [
    { ...device('here', 'Chrome on Windows', 'computer', signedIn), is_current: true },
    device(
      'phone',
      'Safari on iPhone',
      'phone',
      new Date(Date.now() - 2 * 3_600_000).toISOString(),
    ),
    device('laptop', 'Firefox on macOS', 'computer', '2026-12-14T10:00:00+07:00'),
  ]
}

/** The URL the fake backend serves a new avatar from: a 1x1 PNG, which the CSP allows (`data:`). */
export const AVATAR_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQS7kDAAICAV9Hfkh8AAAAAElFTkSuQmCC'

/** Routes `/api/**` of this page to the fake backend. */
export async function mockBackend(page: Page): Promise<FakeBackend> {
  const account = await accountKeys()
  const { publicKey, signPublicKey } = account
  // Changed by a change of password, which lasts for this page only.
  let { authKey, salt, wrappedPrivateKey, wrappedSignPrivateKey } = account
  const sealed = await walletRecords()
  // This page's own copy: a test that makes, renames or puts a wallet to sleep changes only this one.
  const wallets = {
    list: sealed.list.map((wallet) => ({ ...wallet }) as Record<string, unknown>),
    snapshots: { ...sealed.snapshots },
  }
  const backend: FakeBackend = {
    hasSession: false,
    losesNextAnswer: false,
    logins: 0,
    registrations: [],
    createdWallets: [],
    createdTransactions: [],
    createdTransfers: [],
    passwordChanges: [],
    createdPins: [],
    pinDevices: new Map(),
    passkeys: new Map(),
    countsPasskeys: false,
    avatarUploads: [],
    createdFamilies: [],
    joins: [],
    family: null,
    devices: signedInDevices(),
  }
  let transactions = (await transactionRecords()).map((transaction) => ({ ...transaction }))
  /** Stores a write's balance, or says that it does not build on the last snapshot. */
  const lastSnapshot = (body: Record<string, unknown>) =>
    wallets.snapshots[String(body.wallet)] as { id: string; revision: number } | null
  const isStale = (body: Record<string, unknown>) =>
    (lastSnapshot(body)?.id ?? null) !== (body.snapshot_id ?? null)
  const storeSnapshot = (body: Record<string, unknown>) => {
    const walletId = String(body.wallet)
    const last = lastSnapshot(body)
    if (isStale(body)) return false
    const revision = (last?.revision ?? 0) + 1
    wallets.snapshots[walletId] = {
      id: `snapshot-${walletId}-${revision}`,
      wallet: walletId,
      balance: body.balance,
      revision,
    }
    return true
  }
  // This page's own too: a test makes and renames them.
  const subCategories = new Map<string, string[]>(
    CATEGORIES.map(({ id, name }) => [id, [...(SUB_CATEGORIES[name] ?? [])]]),
  )
  const STALE = 'Snapshot not found or does not match the last snapshot'

  // The avatar a `GET /user` answers with: none until one is uploaded.
  let avatar: string | null = null
  let name = ACCOUNT.name
  let startDate: string | null = null
  let isPinEnabled = false
  let wrongPins = 0
  /** Why the PIN of a request is refused, as the backend says it, or null when it is right. */
  const refusePin = (pin: unknown) => {
    if (wrongPins < 5 && pin === backend.createdPins.at(-1)?.pin) {
      wrongPins = 0
      return null
    }
    wrongPins = Math.min(wrongPins + 1, 5)
    if (wrongPins === 5) backend.pinDevices.clear()
    const reason = wrongPins === 5 ? 'pin_blocked' : 'invalid_pin'
    return { reason, attempts_left: 5 - wrongPins }
  }

  let challenges = 0
  const passkeyChallenge = (allowCredentials: object[]) => ({
    challenge_id: `challenge-${++challenges}`,
    options: {
      challenge: 'AAAA',
      rpId: 'localhost',
      userVerification: 'required',
      allowCredentials,
    },
  })
  /** The passkey as My Account lists it; its credential id is its id here. */
  const passkeyRow = (id: string) => {
    const { name, addedAt } = backend.passkeys.get(id)!
    return { id, credential_id: id, name, created_at: addedAt, last_used_at: null }
  }
  const vault = () => ({
    salt,
    iterations: ITERATIONS,
    public_key: publicKey,
    wrapped_private_key: wrappedPrivateKey,
    sign_public_key: signPublicKey,
    wrapped_sign_private_key: wrappedSignPrivateKey,
  })

  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')
    const isMultipart = (request.headers()['content-type'] ?? '').startsWith('multipart/')
    // A multipart body (the avatar) is not JSON.
    const body = (isMultipart ? {} : (request.postDataJSON() ?? {})) as Record<string, unknown>
    const reply = (status: number, data: unknown, message = 'Success', meta?: object) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ status, message, data, meta }),
      })
    /** One page of ten, with the backend's wrong `total_page` for the categories. */
    const replyPage = (items: unknown[]) => {
      const page = Number(url.searchParams.get('page') ?? 1)
      return reply(200, items.slice((page - 1) * 10, page * 10), 'Success', {
        current_page: page,
        total_data: items.length,
        total_page: page,
      })
    }

    const subCategoriesOf = /^\/categories\/([^/]+)$/.exec(path)
    if (request.method() === 'GET' && subCategoriesOf) {
      const parent = subCategoriesOf[1]!
      const names = subCategories.get(parent) ?? []
      return replyPage(names.map((name) => ({ id: `${parent}-${name}`, name, families: null })))
    }
    if (request.method() === 'POST' && subCategoriesOf) {
      const parent = subCategoriesOf[1]!
      const made = String(body.name)
      subCategories.get(parent)?.push(made)
      return reply(200, { id: `${parent}-${made}`, name: made }, 'Create sub category successful')
    }

    const passkeyOf = /^\/user\/passkeys\/([\w-]{20,})(\/code)?$/.exec(path)
    if (passkeyOf) {
      const id = passkeyOf[1]!
      const known = backend.passkeys.get(id)
      if (request.method() === 'DELETE') {
        if (known && body.otp !== SIGN_UP_CODE) return reply(400, { reason: 'code_invalid' })
        backend.passkeys.delete(id)
        return reply(200, null)
      }
      if (!known) return reply(410, { reason: 'passkey_unknown' })
      if (passkeyOf[2]) return reply(200, { email: ACCOUNT.email, uuid: 'remove-code' })
      known.name = String(body.name)
      return reply(200, passkeyRow(id))
    }

    const snapshotOf = /^\/wallet\/([^/]+)\/snapshot$/.exec(path)
    if (request.method() === 'GET' && snapshotOf) {
      const snapshot = wallets.snapshots[snapshotOf[1]!]
      return snapshot === undefined
        ? reply(403, null, 'You not authorized to do this action!')
        : reply(200, snapshot, 'Wallet snapshot data')
    }

    // Rename (`PUT /wallet/{id}`) and sleep (`POST /wallet/{id}/status`).
    const walletOf = /^\/wallet\/([^/]+)(\/status)?$/.exec(path)
    const renames = request.method() === 'PUT' && walletOf && !walletOf[2]
    const setsStatus = request.method() === 'POST' && walletOf && walletOf[2]
    if (renames || setsStatus) {
      const known = wallets.list.find((wallet) => wallet.id === walletOf[1])
      if (!known) return reply(403, null, 'You do not have admin access to this wallet!')
      if (setsStatus) {
        known.status = body.status
        // Only a sleeping wallet without transactions can be deleted; waking it takes a request back.
        known.can_request_delete = body.status === 'inactive' && !wallets.snapshots[walletOf[1]!]
        known.delete_requested = false
        return reply(200, null, 'Success')
      }
      // Both envelopes are sealed again for the next revision; any other revision is a conflict.
      const stored = known.revision as number
      if (body.revision !== stored + 1) {
        return reply(409, { revision: stored }, 'The wallet was changed by someone else.')
      }
      Object.assign(known, { name: body.name, amount: body.amount, revision: body.revision })
      return reply(200, { id: known.id, revision: body.revision }, 'Wallet updated successfully.')
    }

    const deletionOf = /^\/wallet\/([^/]+)\/delete-request$/.exec(path)
    if (request.method() === 'POST' && deletionOf) {
      const known = wallets.list.find((wallet) => wallet.id === deletionOf[1])
      if (!known?.can_request_delete) return reply(400, null, 'The wallet cannot be deleted')
      Object.assign(known, { can_request_delete: false, delete_requested: true })
      return reply(201, null, 'Wallet deletion requested.')
    }

    // Both sides of a transfer change, or neither does.
    const transferPath = /^\/transaction\/transfer(?:\/([^/]+))?$/.exec(path)
    if (transferPath) {
      type Side = Record<string, unknown>
      const sides = { out: body.out as Side, in: body.in as Side }
      const both = [sides.out, sides.in]
      if (request.method() === 'POST') backend.createdTransfers.push(body)
      if (both.some(isStale)) return reply(400, null, STALE)
      const id = String(transferPath[1] ?? body.transfer_id)
      const isSide = (transaction: Fields) => (transaction.transfer as Side | null)?.id === id
      if (request.method() === 'DELETE') {
        both.forEach(storeSnapshot)
        transactions = transactions.filter((transaction) => !isSide(transaction))
        return reply(200, null, 'Transfer deleted successfully')
      }
      if (request.method() === 'PUT') {
        for (const known of transactions.filter(isSide)) {
          const side = both.find(({ wallet }) => wallet === (known.wallet as Side).id)!
          if (side.revision !== (known.revision as number) + 1) {
            return reply(409, { revisions: { out: 0, in: 0 } }, 'The transfer was changed.')
          }
          Object.assign(known, {
            amount: side.amount,
            note: side.description,
            revision: side.revision,
            transaction_date: body.transaction_date,
          })
        }
        both.forEach(storeSnapshot)
        return reply(200, null, 'Transfer updated successfully')
      }
      both.forEach(storeSnapshot)
      for (const direction of ['in', 'out'] as const) {
        const side = sides[direction]
        const other = sides[direction === 'in' ? 'out' : 'in']
        transactions.unshift({
          id: side.transaction_id,
          categories: { id: '8b7d4e19-2c35-4f6a-b1d8-0e9a6c3f5247', name: 'Transfer', icon: null },
          transaction_type: { id: '3f0c1a52-6d1e-4b57-9a43-7c2e5d8b1f60', name: 'Transfer' },
          amount: side.amount,
          note: side.description,
          transaction_date: body.transaction_date,
          revision: 1,
          sub_categories: null,
          wallet: { id: side.wallet, name: 'sealed', family_id: null, key_version: null },
          recorded_by: ACCOUNT.id,
          created_at: new Date().toISOString(),
          transfer: {
            id,
            direction,
            counterpart: { transaction_id: other.transaction_id, wallet_id: other.wallet },
          },
        })
      }
      return reply(201, { transfer_id: id })
    }

    const pinDevice = /^\/auth\/pin\/devices\/([^/]+)(\/unlock)?$/.exec(path)
    if (pinDevice) {
      const id = pinDevice[1]!
      if (request.method() === 'DELETE') {
        backend.pinDevices.delete(id)
        return reply(200, null, 'Disable PIN unlock success')
      }
      const secret = backend.pinDevices.get(id)
      if (!secret) return reply(410, { reason: 'device_gone' }, 'Use your password')
      const refusal = refusePin(body.pin)
      if (refusal) return reply(refusal.attempts_left ? 400 : 410, refusal, 'Invalid PIN')
      return reply(200, {
        secret,
        public_key: publicKey,
        wrapped_private_key: wrappedPrivateKey,
        sign_public_key: signPublicKey,
        wrapped_sign_private_key: wrappedSignPrivateKey,
      })
    }

    const transactionId = /^\/transaction\/([^/]+)$/.exec(path)?.[1]
    if (transactionId) {
      const known = transactions.find(({ id }) => id === transactionId)
      if (!known) return reply(400, null, 'Transaction not found')
      if (request.method() === 'DELETE') {
        if (!storeSnapshot(body)) return reply(400, null, STALE)
        transactions = transactions.filter((transaction) => transaction !== known)
        return reply(200, null, 'Transaction deleted successfully')
      }
      if (body.revision !== (known.revision as number) + 1) {
        return reply(409, { revision: known.revision }, 'The transaction was changed.')
      }
      if (!storeSnapshot(body)) return reply(400, null, STALE)
      if ('sub_category_id' in body) known.sub_categories = subCategoryRecord(body.sub_category_id)
      const category = CATEGORIES.find(({ id }) => id === body.category)!
      Object.assign(known, {
        categories: { id: category.id, name: category.name, icon: null },
        amount: body.amount,
        note: body.description,
        transaction_date: body.transaction_date,
        revision: body.revision,
      })
      return reply(200, null, 'Transaction updated successfully')
    }

    const deviceOf = /^\/user\/sessions\/([^/]+)$/.exec(path)
    if (request.method() === 'DELETE' && deviceOf) {
      backend.devices = backend.devices.filter((device) => device.id !== deviceOf[1])
      return reply(200, null, 'Sign out device success')
    }

    switch (`${request.method()} ${path}`) {
      case 'GET /user/sessions':
        return reply(200, backend.devices, 'Success get sessions')
      case 'DELETE /user/sessions': {
        const revoked = backend.devices.filter((device) => !device.is_current).length
        backend.devices = backend.devices.filter((device) => device.is_current)
        return reply(200, { revoked }, 'Sign out other devices success')
      }
      case 'GET /transaction': {
        const query = url.searchParams
        const size = Number(query.get('per_page') ?? 10)
        const page = Number(query.get('page') ?? 1)
        const found = transactions.filter(({ transaction_date, wallet }) => {
          const date = String(transaction_date)
          const walletId = query.get('wallet_id')
          return (
            date >= query.get('start_date')! &&
            date <= query.get('end_date')! &&
            (!walletId || (wallet as { id: string }).id === walletId)
          )
        })
        return reply(200, found.slice((page - 1) * size, page * size), 'Success', {
          current_page: page,
          total_data: found.length,
          total_page: Math.ceil(found.length / size),
        })
      }
      case 'POST /transaction': {
        backend.createdTransactions.push(body)
        if (transactions.some(({ id }) => id === body.transaction_id)) {
          return reply(400, { transaction_id: ['The transaction id has already been taken.'] })
        }
        if (!storeSnapshot(body)) return reply(400, null, STALE)
        const type = String(body.transaction_type).replace('type-', '')
        transactions.unshift({
          ...transactionRecord({
            id: body.transaction_id,
            type,
            category: String(body.category),
            amount: body.amount,
            note: body.description,
            transaction_date: body.transaction_date,
            revision: 1,
            sub_categories: subCategoryRecord(body.sub_category_id),
          }),
          wallet: { id: body.wallet, name: 'sealed', family_id: null, key_version: null },
        })
        if (backend.losesNextAnswer) {
          backend.losesNextAnswer = false
          return route.abort('connectionreset')
        }
        return reply(201, { id: body.transaction_id, revision: 1 })
      }
      case 'GET /wallet':
        return replyPage(wallets.list)
      case 'POST /wallet': {
        // The id comes from the app (it is part of the envelopes' context); revision starts at 1.
        backend.createdWallets.push(body)
        const id = String(body.id)
        const now = new Date().toISOString()
        wallets.list.push({
          id,
          name: body.name,
          amount: body.amount,
          revision: 1,
          type: 'personal',
          status: 'active',
          created_at: now,
          updated_at: now,
        })
        wallets.snapshots[id] = null
        return reply(201, { id, name: body.name, amount: body.amount, revision: 1 }, 'Success')
      }
      case 'GET /categories':
        return replyPage(CATEGORIES)
      case 'POST /auth/pre-register':
        return body.email === ACCOUNT.email
          ? reply(400, null, 'Email already taken!')
          : reply(200, { email: body.email })
      case 'POST /otp/send/register':
        return body.email === ACCOUNT.email
          ? reply(400, null, 'Pre-register expired please try again!')
          : reply(200, { email: body.email, uuid: 'sign-up-uuid' })
      case 'POST /auth/register':
        if (body.otp !== SIGN_UP_CODE) return reply(409, null, 'Invalid OTP!')
        backend.registrations.push(body)
        backend.hasSession = true
        return reply(201, { id: NEW_ACCOUNT_ID, token: 'access-token' })
      case 'POST /auth/salt':
        return reply(200, { salt, iterations: ITERATIONS })
      case 'POST /auth/login':
        if (body.email !== ACCOUNT.email || body.auth_key !== authKey) {
          return reply(400, null, 'Wrong email or credentials!')
        }
        backend.hasSession = true
        backend.logins += 1
        wrongPins = 0
        return reply(200, {
          id: ACCOUNT.id,
          name: ACCOUNT.name,
          avatar: null,
          token: 'access-token',
          public_key: publicKey,
          wrapped_private_key: wrappedPrivateKey,
          sign_public_key: signPublicKey,
          wrapped_sign_private_key: wrappedSignPrivateKey,
        })
      case 'POST /auth/passkey/login/options':
        return reply(200, passkeyChallenge([]))
      case 'POST /auth/passkey/unlock/options':
        return reply(
          200,
          passkeyChallenge([...backend.passkeys.keys()].map((id) => ({ id, type: 'public-key' }))),
        )
      case 'POST /auth/passkey/unlock':
      case 'POST /auth/passkey/login': {
        const passkey = backend.passkeys.get(String((body.credential as { id?: unknown }).id))
        if (!passkey) return reply(410, { reason: 'passkey_unknown' }, 'Not on any account')
        if (path.endsWith('/unlock')) return reply(200, { ...vault(), ...passkey.keys })
        if (!body.can_unlock) return reply(200, { email: ACCOUNT.email })
        backend.hasSession = true
        backend.logins += 1
        return reply(200, {
          id: ACCOUNT.id,
          name: ACCOUNT.name,
          avatar: null,
          token: 'access-token',
          ...vault(),
          ...passkey.keys,
        })
      }
      case 'GET /user/passkeys':
        return reply(200, { passkeys: [...backend.passkeys.keys()].map(passkeyRow), max: 10 })
      case 'POST /user/passkeys/code':
        return body.auth_key === authKey
          ? reply(200, { email: ACCOUNT.email, uuid: 'passkey-code' })
          : reply(400, { reason: 'invalid_credentials' })
      case 'POST /user/passkeys/options':
        if (body.grant !== 'passkey-grant' && body.otp !== SIGN_UP_CODE) {
          return reply(400, { reason: 'code_invalid' })
        }
        return reply(200, {
          challenge_id: `challenge-${++challenges}`,
          grant: 'passkey-grant',
          options: {
            challenge: 'A'.repeat(43),
            rp: { id: 'localhost', name: 'Orata' },
            user: {
              id: Buffer.from(ACCOUNT.id).toString('base64url'),
              name: ACCOUNT.email,
              displayName: ACCOUNT.name,
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            excludeCredentials: [...backend.passkeys.keys()].map((id) => ({
              id,
              type: 'public-key',
            })),
          },
        })
      case 'POST /user/passkeys': {
        const { id } = body.credential as { id: string }
        backend.passkeys.set(id, {
          name: String(body.name),
          addedAt: new Date().toISOString(),
          keys: {
            passkey_wrapped_private_key: String(body.wrapped_private_key),
            passkey_wrapped_sign_private_key: String(body.wrapped_sign_private_key),
          },
        })
        return reply(200, passkeyRow(id))
      }
      case 'POST /auth/refresh-token':
        return backend.hasSession
          ? reply(200, { token: 'access-token' })
          : reply(401, null, 'Invalid refresh token')
      case 'POST /auth/logout':
        backend.hasSession = false
        return reply(200, null)
      case 'POST /family':
        backend.createdFamilies.push(body)
        return reply(201, { id: body.id }, 'Success to create family')
      case 'POST /family/join':
        backend.joins.push(body)
        // An invitation without the Secret Key: the new member waits for an admin or types the key.
        return reply(
          200,
          {
            id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
            family: FAMILY.id,
            role: 'Member',
            public_key: 'AAAA',
            key_version: 1,
            key_status: 'pending',
            has_secret_key: true,
            unseal_key: null,
          },
          'Success to join family',
        )
      case 'POST /auth/pre-change-password':
        return reply(200, null, 'Pre-change password success')
      case 'POST /otp/send/change-password':
        return reply(200, { email: ACCOUNT.email, uuid: 'password-code' }, 'OTP sent successfully')
      case 'POST /auth/change-password':
        backend.passwordChanges.push(body)
        if (body.old_auth_key !== authKey) {
          return reply(400, null, 'Wrong current password or secret key!')
        }
        if (body.otp !== SIGN_UP_CODE) return reply(400, null, 'Invalid OTP!')
        authKey = String(body.new_auth_key)
        salt = String(body.new_salt)
        wrappedPrivateKey = String(body.new_wrapped_private_key)
        wrappedSignPrivateKey = String(body.new_wrapped_sign_private_key)
        backend.hasSession = false
        backend.pinDevices.clear()
        return reply(200, null, 'Change password success')
      case 'POST /auth/pin/init':
        return reply(200, null, 'Init pin success')
      case 'POST /otp/send/pin':
        return reply(200, { email: ACCOUNT.email, uuid: 'pin-code' }, 'OTP sent successfully')
      case 'POST /auth/pin':
        backend.createdPins.push(body)
        if (body.otp !== SIGN_UP_CODE) return reply(400, null, 'Invalid OTP')
        isPinEnabled = true
        return reply(200, null, 'Create PIN success')
      case 'DELETE /auth/pin': {
        if (!isPinEnabled) return reply(400, null, 'PIN is already disabled')
        if (body.otp !== SIGN_UP_CODE) return reply(400, null, 'Invalid OTP')
        const refusal = refusePin(body.pin)
        if (refusal) return reply(400, refusal, 'Invalid PIN')
        isPinEnabled = false
        backend.pinDevices.clear()
        return reply(200, null, 'Delete PIN success')
      }
      case 'POST /auth/pin/devices': {
        const refusal = refusePin(body.pin)
        if (refusal) return reply(400, refusal, 'Invalid PIN')
        const id = crypto.randomUUID()
        const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        backend.pinDevices.set(id, secret)
        const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        return reply(200, { id, secret, expires_at: expires.toISOString() })
      }
      case 'POST /user/avatar':
        backend.avatarUploads.push({
          contentType: request.headers()['content-type'] ?? '',
        })
        avatar = AVATAR_URL
        return reply(200, { avatar }, 'Success to update user avatar')
      case 'PUT /user/date':
        startDate = String(body.date)
        return reply(200, null, 'Success to update user date')
      case 'PUT /user':
        name = String(body.name)
        return reply(200, { name }, 'Success to update user profile')
      case 'GET /user':
        return reply(200, {
          id: ACCOUNT.id,
          name,
          email: ACCOUNT.email,
          avatar,
          config: {
            is_pin_enabled: isPinEnabled ? 1 : 0,
            start_date_month: startDate,
            ...(backend.countsPasskeys && { passkey_count: backend.passkeys.size }),
          },
          family: backend.family,
        })
      case `GET /family/${FAMILY.id}/my-key`:
        // A member whom no admin has given the key yet: the Family screen is locked until the
        // Secret Key is entered (opening it takes the real family crypto, which these tests skip).
        return reply(200, {
          public_key: 'AAAA',
          key_version: 1,
          wrapped_private_key: null,
          key_status: 'pending',
          rotation_required_at: null,
          has_secret_key: true,
          secret_generation: 1,
        })
      default:
        return reply(404, null, 'Data not found')
    }
  })
  return backend
}

/** Fills the login form's second step and signs in. */
export async function unlock(page: Page, { secretKey = true, remember = false } = {}) {
  await page.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  if (secretKey) {
    await page.getByRole('textbox', { name: 'Secret Key' }).fill((await accountKeys()).secretKey)
    if (remember) {
      await page.getByRole('checkbox', { name: 'Remember Secret Key on this device' }).check()
    }
  }
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

/** Opens `path`, which sends the signed-out browser to login, and signs in to come back to it. */
export async function signIn(
  page: Page,
  path = '/',
  {
    family = null,
    prepare,
  }: {
    family?: FakeBackend['family']
    /** Runs before the page opens, e.g. to add a route that is asked before the fake backend. */
    prepare?: () => Promise<unknown>
  } = {},
): Promise<FakeBackend> {
  const backend = await mockBackend(page)
  backend.family = family
  await prepare?.()
  await page.goto(path)
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page)
  await expect(page).toHaveURL((url) => url.pathname === new URL(path, url).pathname)
  return backend
}
