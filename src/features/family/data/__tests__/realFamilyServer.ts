import { UangkuCrypto, type UnlockedSession } from '@uangku/core-crypto'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import type {
  InviteRequest,
  MemberKeyDto,
  RotationRecordDto,
  SecretWrapBody,
  StagedRecordDto,
} from '../remote/dto'
import { installFakeWebLocks } from './fakeWebLocks'

export interface Person {
  id: string
  session: UnlockedSession
  publicKey: string
  signPublicKey: string
}

/** Two accounts with real keys. */
export async function prepareSessions(): Promise<[Person, Person]> {
  const library = new UangkuCrypto()
  const make = async (): Promise<Person> => {
    const account = await library.prepareRegistration(
      'correct horse',
      null,
      library.defaultKdfIterations,
    )
    return {
      id: crypto.randomUUID(),
      session: account.session,
      publicKey: account.publicKeyBase64,
      signPublicKey: account.signPublicKeyBase64,
    }
  }
  return Promise.all([make(), make()])
}

interface Member {
  person: Person
  role: 'Owner' | 'Admin' | 'Member'
  name: string | null
  nameRevision: number
}

const people = new Map<string, Person>()
let me: Person

export function signInAs(person: Person) {
  me = person
  people.set(person.id, person)
  setActivePinia(createPinia())
  useSessionStore().setAccessToken(person.id)
}

const ok = (data: unknown): FakeResponse => ({ body: envelope(data) })
const refuse = (status: number, data: unknown = null, message = 'Refused'): FakeResponse => ({
  status,
  body: envelope(data, status, message),
})

/** The backend's family endpoints, as far as these flows go: it stores envelopes, unread. */
interface FakeWallet {
  id: string
  name: string
  amount: string
  revision: number
  family_id: string
  /** Who may use it, its maker first. */
  access: string[]
}

interface FakeTransaction {
  id: string
  wallet: string
  amount: string
  note: string | null
  transaction_date: string
  revision: number
  recorded_by: string
}

interface FakeSnapshot {
  id: string
  balance: string
  revision: number
}

export const server = {
  family: { id: '', name: '', revision: 1 },
  publicKey: '',
  keyVersion: 1,
  secret: null as SecretWrapBody | null,
  wraps: new Map<string, string>(),
  members: [] as Member[],
  invitation: null as InviteRequest | null,
  /** The code the invitation takes now: the inviter's, which the real backend works out itself. */
  code: '',
  staged: new Map<string, StagedRecordDto>(),
  wallets: [] as FakeWallet[],
  transactions: [] as FakeTransaction[],
  /** Each wallet's last one. */
  snapshots: new Map<string, FakeSnapshot>(),

  install() {
    Object.assign(server, { family: { id: '', name: '', revision: 1 }, keyVersion: 1 })
    Object.assign(server, { secret: null, members: [], invitation: null, code: '' })
    server.wraps.clear()
    server.wallets = []
    server.transactions = []
    server.snapshots.clear()
    server.staged.clear()
    installFakeWebLocks()
    stubFetch((url, init) => server.handle(url.replace(/^\/api/, ''), init))
  },

  /** Everything a compromised server would have. */
  everything: () =>
    JSON.stringify([
      server.family,
      server.secret,
      server.members,
      server.invitation,
      server.wallets,
      server.transactions,
      [...server.snapshots],
    ]),

  remove(person: Person) {
    server.members = server.members.filter((member) => member.person.id !== person.id)
    server.wraps.delete(person.id)
  },

  records(): RotationRecordDto[] {
    const { id, name, revision } = server.family
    return [
      { table: 'families', record_id: id, field: 'name', scope: id, revision, envelope: name },
      ...server.wallets.flatMap((wallet): RotationRecordDto[] =>
        (['name', 'amount'] as const).map((field) => ({
          table: 'wallets',
          record_id: wallet.id,
          field,
          scope: wallet.id,
          revision: wallet.revision,
          envelope: wallet[field],
        })),
      ),
      ...server.transactions.flatMap((item): RotationRecordDto[] =>
        (['amount', 'note'] as const).flatMap((field) => {
          const sealed = item[field]
          if (!sealed) return []
          const { id: record_id, wallet: scope, revision: at } = item
          return [
            { table: 'transactions', record_id, field, scope, revision: at, envelope: sealed },
          ]
        }),
      ),
      ...[...server.snapshots].map(([wallet, snapshot]): RotationRecordDto => ({
        table: 'wallet_snapshots',
        record_id: wallet,
        field: 'balance',
        scope: wallet,
        revision: snapshot.revision,
        envelope: snapshot.balance,
      })),
      ...server.members.flatMap((member): RotationRecordDto[] =>
        member.name === null
          ? []
          : [
              {
                table: 'family_members',
                record_id: member.person.id,
                field: 'display_name',
                scope: id,
                revision: member.nameRevision,
                envelope: member.name,
              },
            ],
      ),
    ]
  },

  /** Family wallets: only who was added reads one, and its maker is its admin. */
  handleWallet(fullPath: string, method: string, body: Record<string, never>): FakeResponse {
    const [path, query] = fullPath.split('?')
    const list = (data: unknown[]) => ({
      body: {
        ...envelope(data),
        meta: { current_page: 1, total_data: data.length, total_page: 1 },
      },
    })
    const [, , id, action] = path!.split('/')
    const wallet = server.wallets.find((item) => item.id === id)
    if (method !== 'GET' && body.key_version !== undefined) {
      if (body.key_version !== server.keyVersion) {
        return refuse(409, { key_version: server.keyVersion })
      }
    }
    if (!id && method === 'POST') {
      const created: FakeWallet = {
        ...(body as object as FakeWallet),
        revision: 1,
        access: [me.id],
      }
      server.wallets.push(created)
      return ok(created)
    }
    if (!id) {
      const familyId = new URLSearchParams(query).get('family_id')
      return list(
        server.wallets
          .filter((item) => item.family_id === familyId && item.access.includes(me.id))
          .map(({ access, ...item }) => ({
            ...item,
            type: 'family',
            status: 'active',
            key_version: server.keyVersion,
            role: access[0] === me.id ? 'Admin' : 'Member',
            created_at: '2026-12-16T10:00:00+07:00',
          })),
      )
    }
    if (action === 'snapshot') return ok(server.snapshots.get(id!) ?? null)
    if (action === 'member' && method === 'POST') {
      wallet!.access.push((body as object as { user_id: string }).user_id)
      return ok(null)
    }
    if (action === 'member') {
      return list(
        wallet!.access.map((userId, index) => ({
          id: userId,
          avatar: null,
          role: index === 0 ? 'Admin' : 'Member',
        })),
      )
    }
    const { name, amount, revision } = body as object as FakeWallet
    Object.assign(wallet!, { name, amount, revision })
    return ok({ id, revision })
  },

  /** Transactions in family wallets, for whoever may use the wallet. */
  handleTransaction(fullPath: string, method: string, body: Record<string, never>): FakeResponse {
    const [path, query] = fullPath.split('?')
    const usable = (walletId: string) =>
      server.wallets.some((item) => item.id === walletId && item.access.includes(me.id))
    if (method === 'GET') {
      const asked = new URLSearchParams(query)
      const found = server.transactions
        .filter((item) => usable(item.wallet))
        .filter((item) => asked.get('family_id') || item.recorded_by === me.id)
        .map(({ wallet, ...item }) => ({
          ...item,
          categories: { id: 'food', name: 'Food' },
          transaction_type: { id: 'spending', name: 'Spending' },
          sub_categories: null,
          wallet: { id: wallet, family_id: server.family.id, key_version: server.keyVersion },
          created_at: '2026-12-16T10:00:00+07:00',
        }))
      return { body: { ...envelope(found), meta: { total_data: found.length } } }
    }
    const sent = body as object as Record<string, string> & { revision: number }
    const wallet = sent.wallet!
    if (!usable(wallet)) return refuse(403)
    if (body.key_version !== server.keyVersion)
      return refuse(409, { key_version: server.keyVersion })
    const id = path!.split('/')[2]
    const known = server.transactions.find((item) => item.id === id)
    if (id && !known) return refuse(400, null, 'Transaction not found')
    if (method === 'PUT' && sent.revision !== known!.revision + 1) {
      return refuse(409, { revision: known!.revision })
    }
    const last = server.snapshots.get(wallet)
    if ((last?.id ?? null) !== sent.snapshot_id) return refuse(400, null, 'Snapshot not found')
    const revision = (last?.revision ?? 0) + 1
    server.snapshots.set(wallet, { id: `s${revision}`, balance: sent.balance!, revision })
    const fields = {
      amount: sent.amount!,
      note: sent.description ?? null,
      transaction_date: sent.transaction_date!,
    }
    if (method === 'POST') {
      const made = { id: sent.transaction_id!, wallet, revision: 1, recorded_by: me.id }
      server.transactions.push({ ...made, ...fields })
    } else if (method === 'PUT') {
      Object.assign(known!, fields, { revision: sent.revision })
    } else {
      server.transactions = server.transactions.filter((item) => item !== known)
    }
    return ok(null)
  },

  handle(fullPath: string, init: RequestInit): FakeResponse {
    const [path] = fullPath.split('?')
    const body = init.body ? JSON.parse(String(init.body)) : null
    const route = `${init.method ?? 'GET'} ${path!.replace(server.family.id || '-', ':id')}`
    const key = { public_key: server.publicKey, key_version: server.keyVersion }
    const secret = {
      rotation_required_at: null,
      has_secret_key: server.secret !== null,
      secret_generation: server.secret?.secret_generation ?? 0,
    }
    const keys = path!.match(/^\/user\/(.+)\/keys$/)
    if (keys) {
      const person = people.get(keys[1]!)!
      return ok({
        id: person.id,
        public_key: person.publicKey,
        sign_public_key: person.signPublicKey,
      })
    }
    if (route.startsWith('GET /family/invite/')) {
      if (!server.invitation || !path!.includes(server.invitation.id)) return refuse(404)
      return ok({
        sealed_preview: server.invitation.sealed_preview,
        member_count: server.members.length,
        expires_at: '2026-12-16T10:00:00+07:00',
      })
    }
    if (path === '/wallet' || path!.startsWith('/wallet/')) {
      return server.handleWallet(fullPath, init.method ?? 'GET', body)
    }
    if (path!.startsWith('/transaction')) {
      return server.handleTransaction(fullPath, init.method ?? 'GET', body)
    }
    const revoked = path!.match(/\/member\/([^/]+)\/revoke$/)
    if (revoked) {
      server.remove(people.get(revoked[1]!)!)
      return ok(null)
    }
    switch (route) {
      case 'PUT /family/:id':
        if (body.revision !== server.family.revision + 1) {
          return refuse(409, { revision: server.family.revision })
        }
        Object.assign(server.family, { name: body.name, revision: body.revision })
        return ok({ revision: body.revision })
      case 'POST /family/:id/admin':
        server.members.find((m) => m.person.id === body.user_id)!.role = 'Admin'
        return ok(null)
      case 'POST /family/:id/leave':
        server.remove(me)
        return ok(null)
      case 'POST /family':
        server.family = { id: body.id, name: body.name, revision: 1 }
        server.publicKey = body.public_key
        server.secret = {
          secret_wrapped_private_key: body.secret_wrapped_private_key,
          secret_kek: body.secret_kek,
          secret_generation: 1,
        }
        server.wraps.set(me.id, body.wrapped_private_key)
        server.members = [{ person: me, role: 'Owner', name: null, nameRevision: 0 }]
        return ok({ id: body.id })
      case 'GET /family/:id':
        return ok({ ...server.family, ...key, ...secret, member_count: server.members.length })
      case 'GET /family/:id/my-key': {
        const wrap = server.wraps.get(me.id) ?? null
        const status = wrap ? 'granted' : 'pending'
        return ok({ ...key, ...secret, wrapped_private_key: wrap, key_status: status })
      }
      case 'POST /family/:id/my-key':
        if (body.recipient_public_key !== me.publicKey) return refuse(409, { user_id: me.id })
        server.wraps.set(me.id, body.wrapped_private_key)
        return ok(null)
      case 'GET /family/:id/secret-wrap': {
        const { secret_kek, ...wrap } = server.secret!
        const admin = server.members.some((m) => m.person.id === me.id && m.role === 'Owner')
        return ok({ ...key, ...wrap, ...(admin && { secret_kek }) })
      }
      case 'GET /family/:id/member':
      case 'GET /family/:id/admin': {
        const list = server.members
          .filter((member) => route.endsWith('member') || member.role === 'Owner')
          .map((member) => ({
            id: member.person.id,
            avatar: null,
            role: member.role,
            key_status: server.wraps.has(member.person.id) ? 'granted' : 'pending',
            display_name: member.name,
            display_name_revision: member.nameRevision,
            created_at: '2026-12-16T10:00:00+07:00',
          }))
        return { body: { ...envelope(list), meta: { total_data: list.length } } }
      }
      case 'PUT /family/:id/profile': {
        const member = server.members.find((m) => m.person.id === me.id)!
        if (body.revision !== member.nameRevision + 1) {
          return refuse(409, { revision: member.nameRevision })
        }
        Object.assign(member, { name: body.display_name, nameRevision: body.revision })
        return ok({ revision: body.revision })
      }
      case 'POST /family/:id/invite':
        server.invitation = body
        return ok({
          id: body.id,
          family: server.family.id,
          expired_at_timestamp: Math.floor(Date.now() / 1000) + 300,
        })
      case 'POST /family/join': {
        const { invitation } = server
        if (!invitation || (body.invitation_id && body.invitation_id !== invitation.id)) {
          return refuse(400, null, 'Family invitation not found')
        }
        if (body.code !== server.code) return refuse(400, null, 'Join code not valid')
        server.invitation = null
        server.members.push({ person: me, role: 'Member', name: null, nameRevision: 0 })
        return ok({
          id: invitation.id,
          family: server.family.id,
          role: 'Member',
          ...key,
          key_status: 'pending',
          has_secret_key: true,
          unseal_key: invitation.unseal_key,
        })
      }
      case 'POST /family/:id/rotation':
        server.staged.clear()
        return ok({ id: crypto.randomUUID(), key_version: body.key_version, expires_at: 'x' })
      case 'GET /family/:id/rotation/records': {
        const data = server.records()
        return ok({ data, meta: { current_page: 1, last_page: 1, total: data.length } })
      }
      case 'POST /family/:id/rotation/records':
        for (const record of body.records as StagedRecordDto[]) {
          server.staged.set(`${record.table}|${record.record_id}|${record.field}`, record)
        }
        return ok({ staged: body.records.length })
      case 'POST /family/:id/rotation/commit':
        return server.commit(body)
    }
    return refuse(500, null, `Unexpected ${route}`)
  },

  commit(body: {
    public_key: string
    key_version: number
    member_keys: MemberKeyDto[]
    secret_wrapped_private_key: string
    secret_kek: string
    secret_generation: number
    secret_change?: boolean
  }): FakeResponse {
    const generation = server.secret!.secret_generation + (body.secret_change ? 1 : 0)
    if (body.secret_generation !== generation) return refuse(409, { reason: 'secret' })
    const name = server.staged.get(`families|${server.family.id}|name`)!
    Object.assign(server.family, { name: name.envelope, revision: name.revision })
    for (const wallet of server.wallets) {
      for (const field of ['name', 'amount'] as const) {
        const staged = server.staged.get(`wallets|${wallet.id}|${field}`)
        if (staged) Object.assign(wallet, { [field]: staged.envelope, revision: staged.revision })
      }
    }
    for (const item of server.transactions) {
      const sealed = (field: string) => server.staged.get(`transactions|${item.id}|${field}`)
      const { envelope: amount, revision } = sealed('amount')!
      Object.assign(item, { amount, revision, note: sealed('note')?.envelope ?? null })
    }
    for (const wallet of server.snapshots.keys()) {
      const { envelope: balance, revision } = server.staged.get(
        `wallet_snapshots|${wallet}|balance`,
      )!
      server.snapshots.set(wallet, { id: `s${revision}`, balance, revision })
    }
    for (const member of server.members) {
      const staged = server.staged.get(`family_members|${member.person.id}|display_name`)
      if (staged) Object.assign(member, { name: staged.envelope, nameRevision: staged.revision })
    }
    server.publicKey = body.public_key
    server.keyVersion = body.key_version
    server.wraps = new Map(body.member_keys.map((k) => [k.user_id, k.wrapped_private_key]))
    server.secret = {
      secret_wrapped_private_key: body.secret_wrapped_private_key,
      secret_kek: body.secret_kek,
      secret_generation: body.secret_generation,
    }
    return ok({ key_version: body.key_version })
  },
}
