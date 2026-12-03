import { expect, type Page } from '@playwright/test'
import { UangkuCrypto } from '@uangku/core-crypto'

/**
 * A fake Uangku backend for the e2e tests, served with `page.route`, so CI needs no server or
 * database. The account's keys are made with the real crypto library (at a low iteration count to
 * stay fast), so the browser runs the real login derivation and unwraps a real private key.
 */
export const ACCOUNT = {
  id: 'user-orata',
  name: 'Orata',
  email: 'orata@email.com',
  password: 'example-password',
}

const ITERATIONS = 1000

interface Keys {
  secretKey: string
  salt: string
  authKey: string
  publicKey: string
  wrappedPrivateKey: string
}

let keys: Promise<Keys> | null = null

/** The account's keys, made once per worker. */
export function accountKeys(): Promise<Keys> {
  keys ??= (async () => {
    const registration = await new UangkuCrypto().prepareRegistration(
      ACCOUNT.password,
      null,
      ITERATIONS,
    )
    registration.session.destroy()
    return {
      secretKey: registration.secretKey,
      salt: registration.saltBase64,
      authKey: registration.authKey,
      publicKey: registration.publicKeyBase64,
      wrappedPrivateKey: registration.wrappedPrivateKeyBase64,
    }
  })()
  return keys
}

/** A dot, as a `data:` URL: the built app's Content-Security-Policy lets it load. */
const ICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const CATEGORIES = [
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

let sealedWallets: Promise<{ list: object[]; snapshots: Record<string, object | null> }> | null =
  null

/** The wallets as the backend keeps them: sealed to the account's public key. */
function walletRecords() {
  sealedWallets ??= (async () => {
    const { publicKey } = await accountKeys()
    const crypto = new UangkuCrypto()
    const seal = (plaintext: string) => crypto.sealEnvelope(publicKey, plaintext)
    const list = []
    const snapshots: Record<string, object | null> = {}
    for (const wallet of WALLETS) {
      list.push({
        id: wallet.id,
        name: await seal(wallet.name),
        amount: await seal(wallet.amount),
        type: 'personal',
        status: 'active',
        created_at: wallet.created_at,
        updated_at: wallet.created_at,
      })
      snapshots[wallet.id] = wallet.balance && {
        id: `snapshot-${wallet.id}`,
        wallet: wallet.id,
        wallet_transaction: `transaction-${wallet.id}`,
        balance: await seal(wallet.balance),
      }
    }
    return { list, snapshots }
  })()
  return sealedWallets
}

/** The code the fake backend "emails" during sign-up. */
export const SIGN_UP_CODE = '123456'

export interface FakeBackend {
  /** Whether the browser holds a refresh cookie: a session that survives a reload. */
  hasSession: boolean
  logins: number
  /** The bodies of the sign-up requests that created an account. */
  registrations: Record<string, unknown>[]
}

/** Routes `/api/**` of this page to the fake backend. */
export async function mockBackend(page: Page): Promise<FakeBackend> {
  const { authKey, salt, publicKey, wrappedPrivateKey } = await accountKeys()
  const sealed = await walletRecords()
  // This page's own copy: a test that makes, renames or puts a wallet to sleep changes only this one.
  const wallets = {
    list: sealed.list.map((wallet) => ({ ...wallet }) as Record<string, unknown>),
    snapshots: { ...sealed.snapshots },
  }
  let madeWallets = 0
  const backend: FakeBackend = { hasSession: false, logins: 0, registrations: [] }

  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>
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
      const parent = CATEGORIES.find((category) => category.id === subCategoriesOf[1])
      const names = SUB_CATEGORIES[parent?.name ?? ''] ?? []
      return replyPage(names.map((name) => ({ id: `${parent!.id}-${name}`, name, families: null })))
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
      if (setsStatus) known.status = body.status
      else known.name = body.name
      return reply(200, null, 'Success')
    }

    switch (`${request.method()} ${path}`) {
      case 'GET /wallet':
        return replyPage(wallets.list)
      case 'POST /wallet': {
        // The backend answers with an id of its own, a UUID; the name and amount stay sealed.
        const id = `00000000-0000-4000-8000-${String(++madeWallets).padStart(12, '0')}`
        const now = new Date().toISOString()
        wallets.list.push({
          id,
          name: body.name,
          amount: body.amount,
          type: 'personal',
          status: 'active',
          created_at: now,
          updated_at: now,
        })
        wallets.snapshots[id] = null
        return reply(201, { id, name: body.name, amount: body.amount }, 'Success')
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
        return reply(201, { id: 'user-new', token: 'access-token' })
      case 'POST /auth/salt':
        return reply(200, { salt, iterations: ITERATIONS })
      case 'POST /auth/login':
        if (body.email !== ACCOUNT.email || body.auth_key !== authKey) {
          return reply(400, null, 'Wrong email or credentials!')
        }
        backend.hasSession = true
        backend.logins += 1
        return reply(200, {
          id: ACCOUNT.id,
          name: ACCOUNT.name,
          avatar: null,
          token: 'access-token',
          public_key: publicKey,
          wrapped_private_key: wrappedPrivateKey,
        })
      case 'POST /auth/refresh-token':
        return backend.hasSession
          ? reply(200, { token: 'access-token' })
          : reply(401, null, 'Invalid refresh token')
      case 'POST /auth/logout':
        backend.hasSession = false
        return reply(200, null)
      case 'GET /user':
        return reply(200, {
          id: ACCOUNT.id,
          name: ACCOUNT.name,
          email: ACCOUNT.email,
          avatar: null,
          config: { is_pin_enabled: 0, start_date_month: null },
          family: null,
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
    if (remember) await page.getByRole('checkbox', { name: /Remember Secret Key/ }).check()
  }
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Opens `path`, which sends the signed-out browser to login, and signs in to come back to it. */
export async function signIn(page: Page, path = '/'): Promise<FakeBackend> {
  const backend = await mockBackend(page)
  await page.goto(path)
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page)
  await expect(page).toHaveURL((url) => url.pathname === new URL(path, url).pathname)
  return backend
}
