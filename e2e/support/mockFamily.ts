import { EnvelopeContextInput, UangkuCrypto } from '@uangku/core-crypto'
import type { Page } from '@playwright/test'
import { ACCOUNT, accountKeys, CATEGORIES, FAMILY, isoToday } from './mockApi'

export const HOME_ID = '44444444-4444-4444-8444-444444444444'
/** A member whose safety number the account has not compared: what they sign is not trusted. */
const UTAMI = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

interface FamilyWallet {
  id: string
  name: string
  /** Its starting balance. */
  amount: string
  /** Of the last snapshot; null: no transaction yet. */
  balance: string | null
}

interface FamilyTransaction {
  /** Of the category, which also says whether it is income. */
  category: string
  amount: string
  note: string
  by?: 'Utami'
}

/**
 * A family whose key the account holds, asked before the fake backend: real keys and envelopes, so
 * the browser opens and verifies them as it would the backend's. The transactions are all of today,
 * in the first wallet. Pass it as `signIn`'s `prepare`, with `family` set.
 */
export async function mockFamily(
  page: Page,
  wallets: FamilyWallet[],
  transactions: FamilyTransaction[] = [],
): Promise<void> {
  const library = new UangkuCrypto()
  const account = await accountKeys()
  const utami = transactions.some(({ by }) => by)
    ? await library.prepareRegistration('another password', null, 600_000)
    : null
  const key = await library.createFamilyKey(account.session, ACCOUNT.id, FAMILY.id)
  const seal = (
    table: string,
    id: string,
    field: string,
    scope: string,
    text: string,
    by?: string,
  ) =>
    library.sealEnvelope(
      by ? utami!.session : account.session,
      by ? UTAMI : ACCOUNT.id,
      key.publicKeyBase64,
      new EnvelopeContextInput(table, id, field, scope, 1),
      text,
    )

  const name = await seal('families', FAMILY.id, 'name', FAMILY.id, 'Keluarga Orata')
  const inFamily = { family_id: FAMILY.id, key_version: key.keyVersion }
  // Of today like the transactions, so that a year has the starting balances in it whenever it runs.
  const createdAt = new Date().toISOString()
  const snapshots = new Map<string, object | null>()
  const walletList: object[] = []
  for (const { id, name, amount, balance } of wallets) {
    walletList.push({
      id,
      ...inFamily,
      name: await seal('wallets', id, 'name', id, name),
      amount: await seal('wallets', id, 'amount', id, amount),
      revision: 1,
      type: 'family',
      status: 'active',
      role: 'Admin',
      created_at: createdAt,
      updated_at: createdAt,
    })
    snapshots.set(
      id,
      balance === null
        ? null
        : {
            id: `snapshot-${id}`,
            wallet: id,
            balance: await seal('wallet_snapshots', id, 'balance', id, balance),
            revision: 1,
          },
    )
  }
  const transactionList = await Promise.all(
    transactions.map(async ({ category, amount, note, by }, index) => {
      const id = `55555555-5555-4555-8555-55555555555${index}`
      const wallet = wallets[0]!.id
      const known = CATEGORIES.find((item) => item.name === category)!
      return {
        id,
        amount: await seal('transactions', id, 'amount', wallet, amount, by),
        note: await seal('transactions', id, 'note', wallet, note, by),
        transaction_date: isoToday(),
        revision: 1,
        categories: { id: known.id, name: known.name, icon: null },
        sub_categories: null,
        transaction_type: known.transaction_types,
        wallet: { id: wallet, name: 'sealed', ...inFamily },
        recorded_by: by ? UTAMI : ACCOUNT.id,
        created_at: createdAt,
        transfer: null,
      }
    }),
  )
  const members = [
    { id: ACCOUNT.id, role: 'Owner' },
    ...(utami ? [{ id: UTAMI, role: 'Member' }] : []),
  ].map((member) => ({
    ...member,
    avatar: null,
    key_status: 'granted',
    display_name: null,
    display_name_revision: 0,
    created_at: createdAt,
  }))
  const keyState = {
    public_key: key.publicKeyBase64,
    key_version: key.keyVersion,
    rotation_required_at: null,
    has_secret_key: true,
    secret_generation: 1,
  }

  await page.route('**/api/**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')
    const query = url.searchParams
    const reply = (data: unknown, meta?: object) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 200, message: 'Success', data, meta }),
      })
    const list = (items: unknown[]) =>
      reply(items, { current_page: 1, total_data: items.length, total_page: 1 })

    const ofFamily = query.get('family_id') === FAMILY.id
    const snapshotOf = /^\/wallet\/([^/]+)\/snapshot$/.exec(path)?.[1]
    if (snapshotOf && snapshots.has(snapshotOf)) return reply(snapshots.get(snapshotOf))
    switch (`${request.method()} ${path}`) {
      case 'GET /wallet':
        return ofFamily ? list(walletList) : route.fallback()
      case 'GET /transaction': {
        if (!ofFamily) return route.fallback()
        const isToday =
          isoToday() >= query.get('start_date')! && isoToday() <= query.get('end_date')!
        return list(isToday ? transactionList : [])
      }
      case `GET /family/${FAMILY.id}`:
        return reply({
          id: FAMILY.id,
          name,
          revision: 1,
          member_count: members.length,
          ...keyState,
        })
      case `GET /family/${FAMILY.id}/my-key`:
        return reply({
          ...keyState,
          wrapped_private_key: key.wrappedPrivateKey,
          key_status: 'granted',
        })
      case `GET /family/${FAMILY.id}/member`:
        return list(members)
      case `GET /family/${FAMILY.id}/admin`:
        return list(members.filter(({ role }) => role !== 'Member'))
      case `GET /user/${UTAMI}/keys`:
        return reply({
          id: UTAMI,
          public_key: utami?.publicKeyBase64,
          sign_public_key: utami?.signPublicKeyBase64,
        })
      default:
        return route.fallback()
    }
  })
}
