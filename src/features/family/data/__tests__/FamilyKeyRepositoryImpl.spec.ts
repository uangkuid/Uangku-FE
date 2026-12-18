import type { FamilyKey } from '@uangku/core-crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/core/network/ApiError'
import { installFakeWebLocks } from './fakeWebLocks'
import { createPinia, setActivePinia } from 'pinia'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { LocalKeyPinStore } from '@/core/crypto/keyPins'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyKeyError, type RotationProgress } from '../../domain/model/familyKeys'
import { FamilyKeyRepositoryImpl } from '../FamilyKeyRepositoryImpl'
import { LocalFamilyKeyWatermark } from '../local/FamilyKeyWatermark'
import type { RotationCandidate, RotationCandidateStore } from '../local/RotationCandidateStore'
import type {
  MemberKeyDto,
  RotationRecordDto,
  SecretWrapBody,
  StagedRecordDto,
} from '../remote/dto'

const ME = 'user-1'
const ADMIN = 'admin-2'
const MEMBER = 'member-3'
const FAMILY = '0f8c6c1e-1111-4a6b-9c55-000000000001'

const keys = vi.hoisted(() => ({
  unlocked: true,
  session: { isDestroyed: false, publicKeyBase64: 'PUB', signPublicKeyBase64: 'SIGN_PUB' },
}))

vi.mock('@/core/crypto/keyring', () => ({
  keyring: {
    get session() {
      return keys.unlocked ? keys.session : null
    },
    get userId() {
      return keys.unlocked ? 'user-1' : null
    },
    get isUnlocked() {
      return keys.unlocked
    },
  },
}))

vi.mock('@uangku/core-crypto', () => ({
  EnvelopeContextInput: class {
    constructor(
      readonly table: string,
      readonly recordId: string,
      readonly field: string,
      readonly scope: string,
      readonly revision: number,
    ) {}
  },
  FamilyMemberInput: class {
    constructor(
      readonly userId: string,
      readonly publicKeyBase64: string,
      readonly signPublicKeyBase64: string,
      readonly verifiedSafetyNumber: string | null,
    ) {}
  },
  FamilySecretInput: class {
    constructor(
      readonly secretGeneration: number,
      readonly currentSecretWrappedPrivateKey: string,
      readonly secretKek: string | null,
      readonly secretKekSignerKeysBase64: string[],
      readonly secretKey: string | null,
    ) {}
  },
  UangkuCryptoError: class extends Error {
    constructor(readonly code: string) {
      super(code)
    }
  },
}))

interface Context {
  table: string
  recordId: string
  field: string
  scope: string
  revision: number
}
interface Member {
  userId: string
  publicKeyBase64: string
  signPublicKeyBase64: string
  verifiedSafetyNumber: string | null
}

const canonical = (c: Context) => [c.table, c.recordId, c.field, c.scope, c.revision].join('|')
const memberCtx = (userId: string, familyId: string, keyVersion: number): Context => ({
  table: 'family_member_keys',
  recordId: userId,
  field: 'wrapped_private_key',
  scope: familyId,
  revision: keyVersion,
})

/**
 * A fake envelope v3: `v3~<kid>~<recipient>~<context>~<plaintext>`. Like the real one it opens only
 * for the context it was sealed for, with the recipient's key, and when the writer's key vouches.
 */
const sealed = (kid: string, context: Context, plaintext: string, recipient: string) =>
  ['v3', kid, recipient, canonical(context), plaintext].join('~')

/** Each user's keys as the server serves them, and the safety numbers they give. */
const USERS: Record<string, { publicKey: string; signPublicKey: string; safetyNumber: string }> = {
  [ME]: { publicKey: 'PUB', signPublicKey: 'SIGN_PUB', safetyNumber: '11111 11111' },
  [ADMIN]: { publicKey: 'PUB_ADMIN', signPublicKey: 'SIGN_ADMIN', safetyNumber: '22222 22222' },
  [MEMBER]: { publicKey: 'PUB_MEMBER', signPublicKey: 'SIGN_MEMBER', safetyNumber: '33333 33333' },
}
const signKeyOf = (userId: string) => USERS[userId]?.signPublicKey

const lib = vi.hoisted(() => ({
  rotations: 0,
  secrets: 0,
  /** When set, opening a wrap of this version calls `reached`, then waits for `until`. */
  hold: null as { keyVersion: number; reached: () => void; until: Promise<void> } | null,
}))

interface SecretInput {
  secretGeneration: number
  currentSecretWrappedPrivateKey: string
  secretKek: string
  secretKekSignerKeysBase64: string[]
}

const kekCtx = (familyId: string, generation: number): Context => ({
  table: 'family_keys',
  recordId: familyId,
  field: 'secret_kek',
  scope: familyId,
  revision: generation,
})

/** The family key sealed under a Family Secret Key: bound to the version, generation and secret. */
const secretWrapOf = (
  signer: string,
  publicKey: string,
  keyVersion: number,
  secret: string,
  generation: number,
): SecretWrapBody => ({
  secret_wrapped_private_key: ['fsk', publicKey, keyVersion, generation, secret].join('~'),
  secret_kek: sealed(signer, kekCtx(FAMILY, generation), secret, publicKey),
  secret_generation: generation,
})

function fakeKey(familyId: string, keyVersion: number, publicKeyBase64: string) {
  const key = {
    familyId,
    keyVersion,
    publicKeyBase64,
    isDestroyed: false,
    destroy() {
      key.isDestroyed = true
    },
  }
  return key
}
type FakeKey = ReturnType<typeof fakeKey>

vi.mock('@/core/crypto/uangkuCrypto', async () => {
  const { UangkuCryptoError } = await import('@uangku/core-crypto')
  const fail = (code: string) =>
    new (UangkuCryptoError as unknown as new (c: string) => Error)(code)
  const wrapFor = (granter: string, key: FakeKey, member: Member) => {
    if (!member.verifiedSafetyNumber) throw fail('UNTRUSTED_KEY')
    return {
      userId: member.userId,
      wrappedPrivateKey: sealed(
        granter,
        memberCtx(member.userId, key.familyId, key.keyVersion),
        `PRIV:${key.publicKeyBase64}`,
        member.publicKeyBase64,
      ),
      recipientPublicKeyBase64: member.publicKeyBase64,
    }
  }
  const sealSecret = (signer: string, key: FakeKey, secret: string, generation: number) => {
    const wrap = secretWrapOf(signer, key.publicKeyBase64, key.keyVersion, secret, generation)
    return {
      keyVersion: key.keyVersion,
      secretGeneration: generation,
      secretWrappedPrivateKey: wrap.secret_wrapped_private_key,
      secretKek: wrap.secret_kek,
    }
  }
  /** The secret in `secret_kek`, once its signer verifies and it opens the current wrap. */
  const openSecret = (current: FakeKey, input: SecretInput) => {
    const [, kid, recipient, ctx, secret] = input.secretKek.split('~')
    if (
      recipient !== current.publicKeyBase64 ||
      ctx !== canonical(kekCtx(current.familyId, input.secretGeneration)) ||
      !input.secretKekSignerKeysBase64.includes(signKeyOf(kid!)!)
    ) {
      throw fail('SIGNATURE_INVALID')
    }
    return secret!
  }
  const rotated = (userId: string, current: FakeKey, members: Member[]) => {
    lib.rotations++
    const key = fakeKey(
      current.familyId,
      current.keyVersion + 1,
      `FAM_${current.keyVersion + 1}_${lib.rotations}`,
    )
    const self: Member = {
      userId,
      publicKeyBase64: 'PUB',
      signPublicKeyBase64: 'SIGN_PUB',
      verifiedSafetyNumber: 'self',
    }
    return {
      publicKeyBase64: key.publicKeyBase64,
      keyVersion: key.keyVersion,
      memberKeys: [self, ...members].map((member) => wrapFor(userId, key, member)),
      familyKey: key,
    }
  }
  return {
    uangkuCrypto: () => ({
      generateSecretKey: async () => `SECRET_NEW_${++lib.secrets}`,
      sealFamilySecret: async (
        _session: unknown,
        userId: string,
        key: FakeKey,
        secret: string,
        generation: number,
      ) => sealSecret(userId, key, secret, generation),
      resealFamilySecret: async (
        _session: unknown,
        userId: string,
        current: FakeKey,
        candidate: FakeKey,
        input: SecretInput,
      ) => sealSecret(userId, candidate, openSecret(current, input), input.secretGeneration),
      selfGrantFamilyKey: async (
        _session: unknown,
        userId: string,
        familyId: string,
        keyVersion: number,
        generation: number,
        publicKey: string,
        wrap: string,
        secret: string,
        fingerprint: string | null,
      ) => {
        if (fingerprint !== null && fingerprint !== `FP:${publicKey}`) throw fail('UNTRUSTED_KEY')
        if (wrap !== ['fsk', publicKey, keyVersion, generation, secret].join('~')) {
          throw fail('INTEGRITY_CHECK_FAILURE')
        }
        const key = fakeKey(familyId, keyVersion, publicKey)
        const self: Member = {
          userId,
          publicKeyBase64: 'PUB',
          signPublicKeyBase64: 'SIGN_PUB',
          verifiedSafetyNumber: 'self',
        }
        return { familyKey: key, ownMemberKey: wrapFor(userId, key, self) }
      },
      rotateFamilyKeyWithSecret: async (
        _session: unknown,
        userId: string,
        current: FakeKey,
        members: Member[],
        input: SecretInput,
      ) => {
        const secret = openSecret(current, input)
        const result = rotated(userId, current, members)
        const secretWrap = sealSecret(userId, result.familyKey, secret, input.secretGeneration)
        return { ...result, secretWrap }
      },
      rotateFamilyKeyWithNewSecret: async (
        _session: unknown,
        userId: string,
        current: FakeKey,
        members: Member[],
        generation: number,
      ) => {
        const result = rotated(userId, current, members)
        const newSecretKey = `SECRET_NEW_${++lib.secrets}`
        const secretWrap = sealSecret(userId, result.familyKey, newSecretKey, generation + 1)
        return { ...result, secretWrap, newSecretKey }
      },
      rekeyFamilyMemberName: async (
        _session: unknown,
        userId: string,
        from: FakeKey,
        to: FakeKey,
        memberId: string,
        revision: number,
        json: string,
        adminIds: string[],
        writerKeys: string[],
      ) => {
        const [, kid, recipient, ctx, plaintext] = json.split('~')
        const context = (r: number): Context => ({
          table: 'family_members',
          recordId: memberId,
          field: 'display_name',
          scope: from.familyId,
          revision: r,
        })
        const next = context(revision + 1)
        if (kid !== memberId && !adminIds.includes(kid!)) {
          return sealed(userId, next, '', to.publicKeyBase64)
        }
        if (
          recipient !== from.publicKeyBase64 ||
          ctx !== canonical(context(revision)) ||
          !writerKeys.includes(signKeyOf(kid!)!)
        ) {
          throw fail('SIGNATURE_INVALID')
        }
        return sealed(userId, next, plaintext!, to.publicKeyBase64)
      },
      envelopeSigner: async (json: string) => json.split('~')[1]!,
      sealEnvelope: async (
        _session: unknown,
        kid: string,
        recipient: string,
        context: Context,
        plaintext: string,
      ) => sealed(kid, context, plaintext, recipient),
      keyFingerprint: async (publicKey: string, signPublicKey: string) => {
        const user = Object.values(USERS).find(
          (u) => u.publicKey === publicKey && u.signPublicKey === signPublicKey,
        )
        return { safetyNumber: user?.safetyNumber ?? '99999 99999', qrPayload: 'QR' }
      },
      createFamilyKey: async (_session: unknown, userId: string, familyId: string) => {
        const key = fakeKey(familyId, 1, 'FAM_NEW')
        return {
          publicKeyBase64: key.publicKeyBase64,
          keyVersion: 1,
          wrappedPrivateKey: sealed(userId, memberCtx(userId, familyId, 1), 'PRIV:FAM_NEW', 'PUB'),
          familyKey: key,
        }
      },
      openFamilyKey: async (
        _session: unknown,
        userId: string,
        familyId: string,
        keyVersion: number,
        publicKey: string,
        wrap: string,
        signKeys: string[],
      ) => {
        if (lib.hold?.keyVersion === keyVersion) {
          lib.hold.reached()
          await lib.hold.until
        }
        const [, kid, recipient, ctx, plaintext] = wrap.split('~')
        if (
          recipient !== 'PUB' ||
          ctx !== canonical(memberCtx(userId, familyId, keyVersion)) ||
          plaintext !== `PRIV:${publicKey}` ||
          !signKeys.includes(signKeyOf(kid!)!)
        ) {
          throw fail('SIGNATURE_INVALID')
        }
        return fakeKey(familyId, keyVersion, publicKey)
      },
      grantFamilyKey: async (_session: unknown, userId: string, key: FakeKey, member: Member) =>
        wrapFor(userId, key, member),
      rotateFamilyKey: async (
        _session: unknown,
        userId: string,
        current: FakeKey,
        members: Member[],
      ) => rotated(userId, current, members),
      rekeyFamilyEnvelope: async (
        _session: unknown,
        userId: string,
        from: FakeKey,
        to: FakeKey,
        json: string,
        context: Context,
        writerKeys: string[],
        newContext: Context,
      ) => {
        const [, kid, recipient, ctx, plaintext] = json.split('~')
        if (
          recipient !== from.publicKeyBase64 ||
          ctx !== canonical(context) ||
          !writerKeys.includes(signKeyOf(kid!)!)
        ) {
          throw fail('SIGNATURE_INVALID')
        }
        return sealed(userId, newContext, plaintext!, to.publicKeyBase64)
      },
    }),
  }
})

/** The candidate store, in memory (jsdom has no IndexedDB). */
class MemoryCandidates implements RotationCandidateStore {
  readonly saved = new Map<string, RotationCandidate>()
  async get(ownerId: string, familyId: string) {
    return this.saved.get(`${ownerId}:${familyId}`) ?? null
  }
  async put(ownerId: string, candidate: RotationCandidate) {
    this.saved.set(`${ownerId}:${candidate.familyId}`, structuredClone(candidate))
  }
  async delete(ownerId: string, familyId: string) {
    this.saved.delete(`${ownerId}:${familyId}`)
  }
  async deleteUpTo(ownerId: string, familyId: string, keyVersion: number) {
    const saved = this.saved.get(`${ownerId}:${familyId}`)
    if (saved && saved.keyVersion <= keyVersion) this.saved.delete(`${ownerId}:${familyId}`)
  }
}

interface Rotation {
  /** Missing for one started elsewhere: this device never learns its id. */
  id?: string
  startedBy: string
  keyVersion: number
  staged: Map<string, StagedRecordDto>
}

/** The backend's family key state and rotation endpoints (`docs/encryption.md` §9.1). */
const server = {
  keyVersion: 1,
  publicKey: 'FAM_1',
  wraps: new Map<string, MemberKeyDto>(),
  records: [] as RotationRecordDto[],
  rotation: null as Rotation | null,
  starts: 0,
  /** The Family Secret Key's wrap, for a family that has one. */
  secret: null as SecretWrapBody | null,
  rotationRequiredAt: null as string | null,
  adminIds: [] as string[],
  commits: [] as Record<string, unknown>[],
  calls: [] as string[],
  /** Runs before a commit is handled; an answer replaces the server's. */
  beforeCommit: undefined as (() => FakeResponse | Error | undefined) | undefined,
  /** Runs before a batch is staged. */
  beforeStage: undefined as (() => void) | undefined,
  /** Fails every rotation start, as a closed tab never sends it. */
  blockStart: false,
}

const recordKey = (r: { table: string; record_id: string; field: string }) =>
  `${r.table}|${r.record_id}|${r.field}`
const recordCtx = (r: RotationRecordDto, revision = r.revision): Context => ({
  table: r.table,
  recordId: r.record_id,
  field: r.field,
  scope: r.scope,
  revision,
})

function record(
  table: RotationRecordDto['table'],
  id: string,
  field: string,
  scope: string,
  writer: string,
  plaintext: string,
): RotationRecordDto {
  const base = { table, record_id: id, field, scope, revision: 1, envelope: '' }
  return { ...base, envelope: sealed(writer, recordCtx(base), plaintext, server.publicKey) }
}

function wrapOf(granter: string, userId: string, keyVersion: number, publicKey: string) {
  return {
    user_id: userId,
    wrapped_private_key: sealed(
      granter,
      memberCtx(userId, FAMILY, keyVersion),
      `PRIV:${publicKey}`,
      USERS[userId]!.publicKey,
    ),
    recipient_public_key: USERS[userId]!.publicKey,
  }
}

function handle(url: string, init: RequestInit): FakeResponse | Error {
  const method = init.method ?? 'GET'
  const path = url.replace(/^\/api/, '')
  const body = init.body ? JSON.parse(String(init.body)) : null
  server.calls.push(`${method} ${path.split('?')[0]}`)
  const family = `/family/${FAMILY}`

  const userKeys = path.match(/^\/user\/([^/]+)\/keys$/)
  if (userKeys) {
    const user = USERS[userKeys[1]!]!
    return {
      body: envelope({
        id: userKeys[1],
        public_key: user.publicKey,
        sign_public_key: user.signPublicKey,
      }),
    }
  }
  const conflict = (data: unknown): FakeResponse => ({
    status: 409,
    body: envelope(data, 409, 'Conflict'),
  })
  if (path === `${family}/my-key` && method === 'POST') {
    if (server.wraps.has(ME)) return conflict({ user_id: ME, reason: 'already_granted' })
    if (body.key_version !== server.keyVersion) return conflict({ key_version: server.keyVersion })
    server.wraps.set(ME, { user_id: ME, ...body })
    return { body: envelope(null) }
  }
  if (path === `${family}/secret-wrap`) {
    if (!server.secret) return { status: 404, body: envelope(null, 404, 'No secret') }
    const key = { public_key: server.publicKey, key_version: server.keyVersion }
    return { body: envelope({ ...key, ...server.secret }) }
  }
  if (path === `${family}/secret` && method === 'PUT') {
    const stored = server.secret?.secret_generation ?? 0
    if (body.secret_generation !== stored + 1) return conflict({ secret_generation: stored })
    const { key_version: keyVersion, ...secret } = body
    if (keyVersion !== server.keyVersion) return conflict({ key_version: server.keyVersion })
    server.secret = secret
    return { body: envelope({ secret_generation: body.secret_generation }) }
  }
  if (path.startsWith(`${family}/admin?`)) {
    const admins = server.adminIds.map((id) => ({ id, role: 'Admin' }))
    return { body: { ...envelope(admins), meta: { total_data: admins.length } } }
  }
  if (path === `${family}/my-key`) {
    const wrap = server.wraps.get(ME)
    return {
      body: envelope({
        public_key: server.publicKey,
        key_version: server.keyVersion,
        wrapped_private_key: wrap?.wrapped_private_key ?? null,
        key_status: wrap ? 'granted' : 'pending',
        rotation_required_at: server.rotationRequiredAt,
        has_secret_key: server.secret !== null,
        secret_generation: server.secret?.secret_generation ?? 0,
      }),
    }
  }
  if (path === `${family}/rotation` && method === 'POST') {
    if (server.blockStart) return new Error('offline')
    if (server.rotation) {
      return {
        status: 409,
        body: envelope(
          { started_by: server.rotation.startedBy, expires_at: '2026-12-09T10:00:00+07:00' },
          409,
          'A rotation is in progress',
        ),
      }
    }
    if (body.key_version !== server.keyVersion + 1) {
      return { status: 409, body: envelope({ key_version: server.keyVersion }, 409, 'Stale') }
    }
    const id = `rotation-${++server.starts}`
    server.rotation = { id, startedBy: ME, keyVersion: body.key_version, staged: new Map() }
    return { body: envelope({ id, key_version: body.key_version, expires_at: 'x' }) }
  }
  if (path === `${family}/rotation` && method === 'DELETE') {
    if (!server.rotation) return { status: 404, body: envelope(null, 404, 'No rotation') }
    server.rotation = null
    return { body: envelope(null) }
  }
  if (path.startsWith(`${family}/rotation/records`) && method === 'GET') {
    if (!server.rotation) return { status: 404, body: envelope(null, 404, 'No rotation') }
    const params = new URLSearchParams(path.split('?')[1])
    const page = Number(params.get('page'))
    const perPage = Number(params.get('per_page'))
    return {
      body: envelope({
        data: server.records.slice((page - 1) * perPage, page * perPage),
        meta: {
          current_page: page,
          last_page: Math.max(1, Math.ceil(server.records.length / perPage)),
          per_page: perPage,
          total: server.records.length,
        },
      }),
    }
  }
  if (path === `${family}/rotation/records` && method === 'POST') {
    server.beforeStage?.()
    if (!server.rotation) return { status: 404, body: envelope(null, 404, 'No rotation') }
    if (body.rotation_id !== server.rotation.id) return conflict({ reason: 'rotation_replaced' })
    for (const staged of body.records as StagedRecordDto[]) {
      server.rotation.staged.set(recordKey(staged), staged)
    }
    return { body: envelope({ staged: body.records.length }) }
  }
  if (path === `${family}/rotation/commit`) {
    const answer = server.beforeCommit?.()
    if (answer) return answer
    const rotation = server.rotation
    if (!rotation) return { status: 404, body: envelope(null, 404, 'No rotation') }
    if (body.rotation_id !== rotation.id) return conflict({ reason: 'rotation_replaced' })
    server.commits.push(body)
    const stored = server.secret?.secret_generation ?? 0
    if (server.secret && !body.secret_kek) {
      return conflict({ reason: 'secret_wrap_required', secret_generation: stored })
    }
    if (!server.secret && body.secret_kek && !body.secret_change) {
      return conflict({ reason: 'no_secret_key' })
    }
    if (body.secret_kek && body.secret_generation !== stored + (body.secret_change ? 1 : 0)) {
      return conflict({ reason: 'secret_generation_changed', secret_generation: stored })
    }
    const missing = server.records.filter(
      (r) => rotation.staged.get(recordKey(r))?.revision !== r.revision + 1,
    ).length
    if (missing > 0) return { status: 409, body: envelope({ missing }, 409, 'Missing records') }
    server.records = server.records.map((r) => ({
      ...r,
      revision: r.revision + 1,
      envelope: rotation.staged.get(recordKey(r))!.envelope,
    }))
    server.keyVersion = body.key_version
    server.publicKey = body.public_key
    server.wraps = new Map(body.member_keys.map((k: MemberKeyDto) => [k.user_id, k]))
    if (body.secret_kek) {
      const { secret_wrapped_private_key, secret_kek, secret_generation } = body
      server.secret = { secret_wrapped_private_key, secret_kek, secret_generation }
    }
    if (!body.secret_kek || body.secret_change) server.rotationRequiredAt = null
    server.rotation = null
    return { body: envelope({ key_version: body.key_version }) }
  }
  if (path === '/family' && method === 'POST') {
    return { body: envelope({ id: body.id }, 201) }
  }
  return { status: 500, body: envelope(null, 500, `Unexpected ${method} ${path}`) }
}

let candidates: MemoryCandidates
let pins: LocalKeyPinStore
let watermark: LocalFamilyKeyWatermark
let repository: FamilyKeyRepositoryImpl
let removeLocks: () => void

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('token')
  localStorage.clear()
  keys.unlocked = true
  lib.rotations = 0
  lib.secrets = 0
  lib.hold = null
  removeLocks = installFakeWebLocks()
  familyKeyring.clear()

  server.keyVersion = 1
  server.publicKey = 'FAM_1'
  server.rotation = null
  server.starts = 0
  server.secret = null
  server.rotationRequiredAt = null
  server.adminIds = [ME]
  server.commits = []
  server.calls = []
  server.beforeCommit = undefined
  server.beforeStage = undefined
  server.blockStart = false
  server.wraps = new Map([
    [ME, wrapOf(ME, ME, 1, 'FAM_1')],
    [MEMBER, wrapOf(ME, MEMBER, 1, 'FAM_1')],
  ])
  server.records = [
    record('families', FAMILY, 'name', FAMILY, ME, 'Keluarga'),
    record('wallets', 'wallet-1', 'name', 'wallet-1', MEMBER, 'Belanja'),
    record('transactions', 'tx-1', 'amount', 'wallet-1', MEMBER, '-25000'),
  ]
  stubFetch(handle)

  candidates = new MemoryCandidates()
  pins = new LocalKeyPinStore()
  watermark = new LocalFamilyKeyWatermark()
  repository = new FamilyKeyRepositoryImpl({ candidates, pins, watermark })
})

afterEach(() => {
  removeLocks()
  vi.unstubAllGlobals()
})

/** Compares a member's safety number in person, as the verify screen would. */
async function verify(userId: string) {
  const { safetyNumber } = await repository.memberSafetyNumber(userId)
  expect(repository.confirmSafetyNumber(userId, safetyNumber)).toBe(true)
}

function failureOf(error: unknown) {
  expect(error).toBeInstanceOf(FamilyKeyError)
  return (error as FamilyKeyError).failure
}

describe('openFamilyKey', () => {
  it('opens the wrap this user signed and accepts its version as current', async () => {
    await expect(repository.openFamilyKey(FAMILY)).resolves.toEqual({
      familyId: FAMILY,
      keyVersion: 1,
      rotationRequired: false,
      hasSecretKey: false,
      secretGeneration: 0,
    })

    expect(familyKeyring.get(FAMILY)?.publicKeyBase64).toBe('FAM_1')
    expect(watermark.get(ME, FAMILY)).toBe(1)
  })

  it('reports a member still waiting for the key', async () => {
    server.wraps.delete(ME)

    expect(failureOf(await repository.openFamilyKey(FAMILY).catch((e) => e))).toEqual({
      reason: 'pending',
    })
  })

  it('refuses an older version than one accepted before', async () => {
    await watermark.raise(ME, FAMILY, 2)

    expect(failureOf(await repository.openFamilyKey(FAMILY).catch((e) => e))).toEqual({
      reason: 'rolledBack',
      served: 1,
      accepted: 2,
    })
    expect(familyKeyring.get(FAMILY)).toBeNull()
  })

  it('keeps the newer key when an older open finishes after it', async () => {
    let release!: () => void
    let reached!: () => void
    const holding = new Promise<void>((resolve) => (reached = resolve))
    lib.hold = {
      keyVersion: 1,
      reached,
      until: new Promise<void>((resolve) => (release = resolve)),
    }
    // The older open read `my-key` at version 1 and passed the first check: it waits in the wrap.
    const older = repository.openFamilyKey(FAMILY).catch((e) => e)
    await holding

    // Meanwhile the family rotated, and a newer open accepts version 2 and installs it.
    server.keyVersion = 2
    server.publicKey = 'FAM_2'
    server.wraps.set(ME, wrapOf(ME, ME, 2, 'FAM_2'))
    await expect(repository.openFamilyKey(FAMILY)).resolves.toMatchObject({ keyVersion: 2 })
    const newer = familyKeyring.get(FAMILY)

    release()
    expect(failureOf(await older)).toMatchObject({ reason: 'rolledBack', served: 1, accepted: 2 })
    expect(familyKeyring.get(FAMILY)).toBe(newer)
    expect(newer?.keyVersion).toBe(2)
  })

  it('does not accept a version the browser will not record', async () => {
    const refusing = new FamilyKeyRepositoryImpl({
      candidates,
      pins,
      watermark: { get: () => 0, raise: async () => false },
    })

    expect(failureOf(await refusing.openFamilyKey(FAMILY).catch((e) => e))).toEqual({
      reason: 'storageUnavailable',
    })
    expect(familyKeyring.get(FAMILY)).toBeNull()
  })

  it('opens a wrap from another admin only once their keys are verified', async () => {
    server.wraps.set(ME, wrapOf(ADMIN, ME, 1, 'FAM_1'))

    expect(failureOf(await repository.openFamilyKey(FAMILY).catch((e) => e))).toEqual({
      reason: 'untrustedGranter',
      userId: ADMIN,
    })

    await verify(ADMIN)
    await expect(repository.openFamilyKey(FAMILY)).resolves.toMatchObject({ keyVersion: 1 })
  })
})

describe('createFamily', () => {
  it('sends the name sealed to the new family key and keeps the key open', async () => {
    const fetchMock = stubFetch(handle)

    const { familyId: id } = await repository.createFamily('Keluarga')

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    expect(body).toMatchObject({ id, public_key: 'FAM_NEW' })
    expect(body.name).toBe(
      sealed(
        ME,
        { table: 'families', recordId: id, field: 'name', scope: id, revision: 1 },
        'Keluarga',
        'FAM_NEW',
      ),
    )
    expect(familyKeyring.get(id)?.keyVersion).toBe(1)
    expect(watermark.get(ME, id)).toBe(1)
  })

  describe('when the answer to the create does not come', () => {
    /** Lets the create through to the server, which commits it, but loses the answer. */
    function loseAnswer(lookup: () => FakeResponse | Error) {
      let created = ''
      const fetchMock = stubFetch((url, init) => {
        if (url === '/api/family' && init.method === 'POST') {
          created = JSON.parse(String(init.body)).id
          return new Error('offline')
        }
        if (url === `/api/family/${created}` && (init.method ?? 'GET') === 'GET') return lookup()
        return handle(url, init)
      })
      return { fetchMock, created: () => created }
    }

    it('keeps the Secret Key when the family is there after all', async () => {
      const { created } = loseAnswer(() => ({ body: envelope({ id: created() }) }))

      const made = await repository.createFamily('Keluarga')

      expect(made.familyId).toBe(created())
      expect(made.secretKey).not.toBe('')
      expect(familyKeyring.get(made.familyId)?.keyVersion).toBe(1)
    })

    it('fails, and keeps nothing, when the server has no such family', async () => {
      loseAnswer(() => ({ status: 404, body: envelope(null, 404, 'Not found') }))

      await expect(repository.createFamily('Keluarga')).rejects.toMatchObject({ status: 0 })

      expect(familyKeyring.get(FAMILY)).toBeNull()
    })

    it('fails when it cannot be told either', async () => {
      const { fetchMock } = loseAnswer(() => new Error('offline'))

      await expect(repository.createFamily('Keluarga')).rejects.toMatchObject({ status: 0 })

      // The create, then two looks.
      expect(fetchMock.mock.calls.filter(([url]) => String(url) !== '/api/user')).toHaveLength(3)
    })

    it('does not look after a refusal', async () => {
      const fetchMock = stubFetch((url, init) =>
        url === '/api/family' && init.method === 'POST'
          ? { status: 400, body: envelope(null, 400, 'Users cannot create more than one family.') }
          : handle(url, init),
      )

      await expect(repository.createFamily('Keluarga')).rejects.toMatchObject({ status: 400 })

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
  })

  it('keeps the new key out of the keyring when the user signed out meanwhile', async () => {
    stubFetch((url, init) => {
      keys.unlocked = false
      return handle(url, init)
    })

    const { familyId: id } = await repository.createFamily('Keluarga')

    expect(familyKeyring.get(id)).toBeNull()
    expect(watermark.get(ME, id)).toBe(0)
  })
})

describe('ownSafetyNumber', () => {
  it('is made from the keys of the unlocked session, without asking the server', async () => {
    const fetchMock = stubFetch(handle)

    const own = await repository.ownSafetyNumber()

    expect(own).toEqual({ safetyNumber: '11111 11111', qrPayload: 'QR' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses when the keys are locked', async () => {
    keys.unlocked = false

    await expect(repository.ownSafetyNumber()).rejects.toThrow('The keys are locked')
  })
})

describe('grantPendingMembers', () => {
  it('wraps the family key only for pending members whose keys are verified', async () => {
    const fetchMock = stubFetch((url, init) => {
      if (url.endsWith('/pending-keys')) {
        return {
          body: envelope(
            [ADMIN, MEMBER].map((userId) => ({
              user_id: userId,
              public_key: USERS[userId]!.publicKey,
              sign_public_key: USERS[userId]!.signPublicKey,
            })),
          ),
        }
      }
      if (url.endsWith('/member-key')) return { body: envelope(null) }
      return handle(url, init)
    })
    await verify(MEMBER)

    await expect(repository.grantPendingMembers(FAMILY)).resolves.toEqual([MEMBER])

    const grant = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/member-key'))!
    expect(JSON.parse(String(grant[1]!.body))).toEqual({
      ...wrapOf(ME, MEMBER, 1, 'FAM_1'),
      key_version: 1,
    })
  })
})

describe('rotateFamilyKey', () => {
  it('re-seals every record to the new key, then commits it for the members kept', async () => {
    await verify(MEMBER)
    const progress = vi.fn<(progress: RotationProgress) => void>()
    const plaintexts = new Map(
      server.records.map((r) => [recordKey(r), r.envelope.split('~')[4]!] as const),
    )

    const result = await repository.rotateFamilyKey(FAMILY, [MEMBER], { onProgress: progress })

    expect(result).toEqual({ keyVersion: 2, rotatedAgain: false, newSecretKey: null })
    const newKey = server.publicKey
    expect(newKey).toBe('FAM_2_1')
    expect(server.records).toHaveLength(3)
    for (const r of server.records) {
      expect(r.revision).toBe(2)
      // The same content, signed by the admin who rotated, sealed to the new key for the next revision.
      expect(r.envelope).toBe(sealed(ME, recordCtx(r), plaintexts.get(recordKey(r))!, newKey))
    }
    expect([...server.wraps.keys()].sort()).toEqual([MEMBER, ME].sort())
    expect(server.wraps.get(MEMBER)).toEqual(wrapOf(ME, MEMBER, 2, newKey))
    expect(familyKeyring.get(FAMILY)?.keyVersion).toBe(2)
    expect(watermark.get(ME, FAMILY)).toBe(2)
    expect(candidates.saved.size).toBe(0)
    expect(progress).toHaveBeenLastCalledWith({ done: 3, total: 3 })
  })

  it('saves the candidate before the first record is uploaded', async () => {
    await verify(MEMBER)
    const savedAtStage: number[] = []
    server.beforeStage = () => savedAtStage.push(candidates.saved.size)

    await repository.rotateFamilyKey(FAMILY, [MEMBER])

    expect(savedAtStage).toEqual([1])
  })

  it('reuses the saved candidate when a cancelled rotation is tried again', async () => {
    await verify(MEMBER)
    // A revoke cancels the rotation just before the commit.
    server.beforeCommit = () => {
      server.rotation = null
      return { status: 404, body: envelope(null, 404, 'No rotation') }
    }

    const cancelled = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)
    expect(failureOf(cancelled)).toEqual({ reason: 'rotationCancelled' })
    const candidate = [...candidates.saved.values()][0]!
    expect(server.keyVersion).toBe(1)

    server.beforeCommit = undefined
    await repository.rotateFamilyKey(FAMILY, [MEMBER])

    expect(lib.rotations).toBe(1)
    expect(server.publicKey).toBe(candidate.publicKey)
  })

  it('stops, signing and aborting nothing, when a record writer cannot be verified', async () => {
    const result = await repository.rotateFamilyKey(FAMILY, []).catch((e) => e)

    expect(failureOf(result)).toMatchObject({
      reason: 'unverifiedRecord',
      record: { writerId: MEMBER },
    })
    // `DELETE …/rotation` names no rotation, so it is the user's call only.
    expect(server.calls).not.toContain(`DELETE /family/${FAMILY}/rotation`)
    expect(server.rotation?.staged.size).toBe(0)
    expect(server.keyVersion).toBe(1)
    expect(server.records.every((r) => r.revision === 1)).toBe(true)

    // Once the writer is verified, the next try goes on with the same rotation and candidate.
    await verify(MEMBER)
    await expect(repository.rotateFamilyKey(FAMILY, [])).resolves.toMatchObject({ keyVersion: 2 })
    expect(server.starts).toBe(1)
    expect(lib.rotations).toBe(1)
  })

  it('never sends its envelopes under a rotation that replaced its own', async () => {
    await verify(MEMBER)
    server.beforeStage = () => {
      // The same user started another one on another device.
      server.rotation = { id: 'other', startedBy: ME, keyVersion: 2, staged: new Map() }
    }

    const replaced = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)
    expect(failureOf(replaced)).toMatchObject({ reason: 'rotationInProgress', startedBy: ME })
    expect(server.rotation?.staged.size).toBe(0)
    server.beforeStage = undefined

    // The former id is forgotten, so the next try is told when the running one ends.
    const again = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)
    expect(failureOf(again)).toMatchObject({
      reason: 'rotationInProgress',
      expiresAt: '2026-12-09T10:00:00+07:00',
    })
    expect(server.rotation?.id).toBe('other')
  })

  it('moves member names, and empties one signed by someone who may not', async () => {
    await verify(MEMBER)
    await verify(ADMIN)
    server.adminIds = [ME]
    server.records = [
      record('family_members', MEMBER, 'display_name', FAMILY, MEMBER, 'Utami'),
      // Named by an admin since demoted: their keys are verified, their right to name is gone.
      record('family_members', ME, 'display_name', FAMILY, ADMIN, 'Palsu'),
    ]

    await repository.rotateFamilyKey(FAMILY, [MEMBER])

    expect(server.records.map((r) => r.envelope.split('~')[4])).toEqual(['Utami', ''])
    expect(server.records.every((r) => r.envelope.split('~')[1] === ME)).toBe(true)
  })

  it('refuses to keep a member whose keys are not verified, before starting', async () => {
    const result = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)

    expect(failureOf(result)).toEqual({ reason: 'untrustedMember', userId: MEMBER })
    expect(server.calls).not.toContain(`POST /family/${FAMILY}/rotation`)
  })

  it('reports a rotation another admin is running', async () => {
    await verify(MEMBER)
    server.rotation = { startedBy: ADMIN, keyVersion: 2, staged: new Map() }

    const result = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)

    expect(failureOf(result)).toMatchObject({ reason: 'rotationInProgress', startedBy: ADMIN })
    expect(lib.rotations).toBe(0)
  })

  it('reads the manifest again when the commit finds records missing', async () => {
    await verify(MEMBER)
    const late = record('transactions', 'tx-2', 'amount', 'wallet-1', MEMBER, '-10000')
    let commits = 0
    server.beforeCommit = () => {
      if (++commits > 1) return undefined
      // A record the first pass never saw: only a fresh manifest stages it.
      server.records = [...server.records, late]
      return { status: 409, body: envelope({ missing: 1 }, 409, 'Missing records') }
    }

    await expect(repository.rotateFamilyKey(FAMILY, [MEMBER])).resolves.toMatchObject({
      keyVersion: 2,
    })
    expect(commits).toBe(2)
    const committed = server.records.find((r) => r.record_id === 'tx-2')!
    expect(committed.revision).toBe(2)
    expect(committed.envelope).toBe(sealed(ME, recordCtx(committed), '-10000', server.publicKey))
  })

  it('reports, never aborts, a rotation of its own it has no candidate for', async () => {
    await verify(MEMBER)
    server.rotation = { startedBy: ME, keyVersion: 2, staged: new Map() }

    const result = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)

    expect(failureOf(result)).toMatchObject({ reason: 'rotationInProgress', startedBy: ME })
    expect(server.calls).not.toContain(`DELETE /family/${FAMILY}/rotation`)
    expect(server.rotation).not.toBeNull()
    expect(lib.rotations).toBe(0)
  })

  it('commits a saved candidate without a removed member, then rotates again', async () => {
    server.records = [record('families', FAMILY, 'name', FAMILY, ME, 'Keluarga')]
    // A candidate for version 2 whose wraps already went out, the removed member's included.
    await candidates.put(ME, {
      familyId: FAMILY,
      keyVersion: 2,
      publicKey: 'CANDIDATE',
      memberKeys: [wrapOf(ME, ME, 2, 'CANDIDATE'), wrapOf(ME, MEMBER, 2, 'CANDIDATE')],
    })

    const result = await repository.rotateFamilyKey(FAMILY, [])

    expect(result).toEqual({ keyVersion: 3, rotatedAgain: true, newSecretKey: null })
    expect(server.keyVersion).toBe(3)
    expect(server.publicKey).not.toBe('CANDIDATE')
    expect([...server.wraps.keys()]).toEqual([ME])
    expect(lib.rotations).toBe(1)
    await expect(repository.openFamilyKey(FAMILY)).resolves.toMatchObject({
      rotationRequired: false,
    })
  })

  it('still owes the follow-up rotation after the tab stopped between the two', async () => {
    server.records = [record('families', FAMILY, 'name', FAMILY, ME, 'Keluarga')]
    await candidates.put(ME, {
      familyId: FAMILY,
      keyVersion: 2,
      publicKey: 'CANDIDATE',
      memberKeys: [wrapOf(ME, ME, 2, 'CANDIDATE'), wrapOf(ME, MEMBER, 2, 'CANDIDATE')],
    })
    // The first commit lands, then the follow-up cannot start (the tab closes, say).
    server.beforeCommit = () => {
      server.beforeCommit = undefined
      server.blockStart = true
      return undefined
    }

    await repository.rotateFamilyKey(FAMILY, []).catch(() => undefined)
    expect(server.keyVersion).toBe(2)

    // A reload: only what the browser stored is left.
    server.blockStart = false
    familyKeyring.clear()
    const reloaded = new FamilyKeyRepositoryImpl({ candidates, pins, watermark })
    await expect(reloaded.openFamilyKey(FAMILY)).resolves.toMatchObject({
      keyVersion: 2,
      rotationRequired: true,
    })

    await reloaded.rotateFamilyKey(FAMILY, [])
    await expect(reloaded.openFamilyKey(FAMILY)).resolves.toMatchObject({
      keyVersion: 3,
      rotationRequired: false,
    })
  })

  it('settles the owed follow-up when its commit landed but the answer was lost', async () => {
    server.records = [record('families', FAMILY, 'name', FAMILY, ME, 'Keluarga')]
    await candidates.put(ME, {
      familyId: FAMILY,
      keyVersion: 2,
      publicKey: 'CANDIDATE',
      memberKeys: [wrapOf(ME, ME, 2, 'CANDIDATE'), wrapOf(ME, MEMBER, 2, 'CANDIDATE')],
    })
    // Both commits reach the server; the answer to the second (the follow-up) never arrives.
    let commits = 0
    stubFetch((url, init) => {
      const answer = handle(url, init)
      const isCommit = (init.method ?? 'GET') === 'POST' && url.endsWith('/rotation/commit')
      return isCommit && ++commits === 2 ? new Error('offline') : answer
    })

    await expect(repository.rotateFamilyKey(FAMILY, [])).rejects.toBeInstanceOf(Error)
    expect(server.keyVersion).toBe(3)

    await expect(repository.openFamilyKey(FAMILY)).resolves.toMatchObject({
      keyVersion: 3,
      rotationRequired: false,
    })
    expect(lib.rotations).toBe(1)
  })

  it('keeps a newer key accepted while its own commit was being answered', async () => {
    await verify(MEMBER)
    const newer = fakeKey(FAMILY, 3, 'FAM_3') as unknown as FamilyKey
    const racing = new FamilyKeyRepositoryImpl({
      candidates,
      pins,
      watermark: {
        get: (owner, family) => watermark.get(owner, family),
        raise: async (owner, family, keyVersion) => {
          if (keyVersion === 2) {
            // Another device rotated again, and an open here installed version 3 first.
            await watermark.raise(owner, family, 3)
            familyKeyring.set(newer)
          }
          return watermark.raise(owner, family, keyVersion)
        },
      },
    })

    // The result reports the version current here, not the older one this run committed.
    await expect(racing.rotateFamilyKey(FAMILY, [MEMBER])).resolves.toEqual({
      keyVersion: 3,
      rotatedAgain: false,
      newSecretKey: null,
    })
    expect(server.keyVersion).toBe(2)
    expect(familyKeyring.get(FAMILY)).toBe(newer)
  })

  it('keeps a candidate saved for a newer version than the one opened', async () => {
    const successor: RotationCandidate = {
      familyId: FAMILY,
      keyVersion: 2,
      publicKey: 'NEXT',
      memberKeys: [wrapOf(ME, ME, 2, 'NEXT')],
    }
    await candidates.put(ME, successor)

    await repository.openFamilyKey(FAMILY)

    expect(await candidates.get(ME, FAMILY)).toEqual(successor)
  })

  it('still refuses the former key here after the browser refused to mark the commit', async () => {
    await verify(MEMBER)
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key.startsWith('uangku.family-key-version.') && value === '2') {
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      setItem.call(this, key, value)
    })

    const result = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)
    expect(failureOf(result)).toEqual({ reason: 'storageUnavailable' })
    expect(server.keyVersion).toBe(2)

    // A server replaying the former version 1 wrap is refused for the rest of this page.
    server.keyVersion = 1
    server.publicKey = 'FAM_1'
    server.wraps.set(ME, wrapOf(ME, ME, 1, 'FAM_1'))
    expect(failureOf(await repository.openFamilyKey(FAMILY).catch((e) => e))).toEqual({
      reason: 'rolledBack',
      served: 1,
      accepted: 2,
    })
    vi.restoreAllMocks()
  })

  it('keeps no committed key the browser will not mark as accepted', async () => {
    await verify(MEMBER)
    let accepted = 0
    const refusing = new FamilyKeyRepositoryImpl({
      candidates,
      pins,
      // Version 1 is recorded when opened; the commit's version 2 is refused.
      watermark: {
        get: () => accepted,
        raise: async (_owner, _family, keyVersion) => {
          if (keyVersion > 1) return false
          accepted = Math.max(accepted, keyVersion)
          return true
        },
      },
    })

    const result = await refusing.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)

    expect(failureOf(result)).toEqual({ reason: 'storageUnavailable' })
    expect(server.keyVersion).toBe(2)
    expect(familyKeyring.get(FAMILY)?.keyVersion).not.toBe(2)
  })

  it('never commits after the keys changed under it', async () => {
    await verify(MEMBER)
    server.beforeStage = () => {
      keys.unlocked = false
    }

    const result = await repository.rotateFamilyKey(FAMILY, [MEMBER]).catch((e) => e)

    expect(result).toBeInstanceOf(Error)
    expect(server.calls).not.toContain(`POST /family/${FAMILY}/rotation/commit`)
  })
})

describe('abortRotation', () => {
  it('treats no rotation in progress as done', async () => {
    await expect(repository.abortRotation(FAMILY)).resolves.toBeUndefined()
  })
})

describe('the Family Secret Key', () => {
  const wrapUnder = (secret: string, generation: number, signer = ME) =>
    secretWrapOf(signer, server.publicKey, server.keyVersion, secret, generation)
  /** The secret that opens the family's current key, read from the server's wrap. */
  const currentSecret = () => server.secret?.secret_wrapped_private_key.split('~')[4]

  beforeEach(() => {
    server.secret = wrapUnder('SECRET_1', 1)
    server.records = [record('families', FAMILY, 'name', FAMILY, ME, 'Keluarga')]
  })

  it('is made with a new family and returned once', async () => {
    const fetchMock = stubFetch(handle)

    const created = await repository.createFamily('Keluarga')

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    expect(created.secretKey).toBe('SECRET_NEW_1')
    expect(body.secret_wrapped_private_key).toBe('fsk~FAM_NEW~1~1~SECRET_NEW_1')
    expect(JSON.stringify(localStorage)).not.toContain('SECRET_NEW_1')
  })

  it('lets a pending member open the key and store their own wrap', async () => {
    server.wraps.delete(ME)

    await expect(
      repository.openFamilyKeyWithSecret(FAMILY, 'SECRET_1', 'FP:FAM_1'),
    ).resolves.toMatchObject({ keyVersion: 1, hasSecretKey: true, secretGeneration: 1 })

    expect(server.wraps.get(ME)).toMatchObject(wrapOf(ME, ME, 1, 'FAM_1'))
    expect(familyKeyring.get(FAMILY)?.publicKeyBase64).toBe('FAM_1')
    expect(watermark.get(ME, FAMILY)).toBe(1)
  })

  it('opens the key even when an admin granted it meanwhile', async () => {
    await expect(
      repository.openFamilyKeyWithSecret(FAMILY, 'SECRET_1', null),
    ).resolves.toMatchObject({ keyVersion: 1 })
    expect(familyKeyring.get(FAMILY)).not.toBeNull()
  })

  it.each([
    ['a wrong Secret Key', 'SECRET_X', null, 'wrongSecretKey'],
    ['a family key the invitation did not name', 'SECRET_1', 'FP:OTHER', 'familyKeyMismatch'],
  ])('stores nothing for %s', async (_name, secret, fingerprint, reason) => {
    server.wraps.delete(ME)

    const result = await repository
      .openFamilyKeyWithSecret(FAMILY, secret, fingerprint)
      .catch((e) => e)

    expect(failureOf(result)).toEqual({ reason })
    expect(server.wraps.has(ME)).toBe(false)
    expect(familyKeyring.get(FAMILY)).toBeNull()
  })

  it('refuses an older Secret Key than one opened before', async () => {
    server.secret = wrapUnder('SECRET_2', 2)
    await repository.checkSecretKey(FAMILY, 'SECRET_2')
    server.secret = wrapUnder('SECRET_1', 1)

    expect(failureOf(await repository.checkSecretKey(FAMILY, 'SECRET_1').catch((e) => e))).toEqual({
      reason: 'secretRolledBack',
      served: 1,
      accepted: 2,
    })
  })

  it('can be replaced without a rotation', async () => {
    const secretKey = await repository.changeSecretKey(FAMILY)

    expect(secretKey).toBe('SECRET_NEW_1')
    expect(server.secret).toEqual(wrapUnder(secretKey, 2))
    expect(server.keyVersion).toBe(1)
  })

  it('is carried over by a rotation nobody left before', async () => {
    const result = await repository.rotateFamilyKey(FAMILY, [])

    expect(result.newSecretKey).toBeNull()
    expect(server.secret).toEqual(wrapUnder('SECRET_1', 1))
    expect(server.commits[server.commits.length - 1]).not.toHaveProperty('secret_change')
  })

  it('is replaced by the rotation after someone left', async () => {
    server.rotationRequiredAt = '2026-12-15T10:00:00+07:00'
    await expect(repository.openFamilyKey(FAMILY)).resolves.toMatchObject({
      rotationRequired: true,
    })

    const result = await repository.rotateFamilyKey(FAMILY, [])

    expect(result).toEqual({
      keyVersion: 2,
      rotatedAgain: false,
      newSecretKey: 'SECRET_NEW_1',
    })
    expect(currentSecret()).toBe('SECRET_NEW_1')
    expect(server.commits[server.commits.length - 1]).toMatchObject({
      secret_change: true,
      secret_generation: 2,
    })
    expect(server.rotationRequiredAt).toBeNull()
  })

  it('does not lock the family when the current secret cannot be trusted', async () => {
    server.secret = wrapUnder('SECRET_1', 1, ADMIN)

    const result = await repository.rotateFamilyKey(FAMILY, []).catch((e) => e)
    expect(failureOf(result)).toEqual({ reason: 'untrustedGranter', userId: ADMIN })
    expect(server.starts).toBe(0)

    // A new one needs nothing of the old.
    await expect(
      repository.rotateFamilyKey(FAMILY, [], { changeSecretKey: true }),
    ).resolves.toMatchObject({ newSecretKey: 'SECRET_NEW_1' })
  })

  it('commits a candidate the former secret may open, then rotates to a new secret', async () => {
    server.rotationRequiredAt = '2026-12-15T10:00:00+07:00'
    await candidates.put(ME, {
      familyId: FAMILY,
      keyVersion: 2,
      publicKey: 'CANDIDATE',
      memberKeys: [wrapOf(ME, ME, 2, 'CANDIDATE'), wrapOf(ME, MEMBER, 2, 'CANDIDATE')],
      secretWrap: secretWrapOf(ME, 'CANDIDATE', 2, 'SECRET_1', 1),
    })

    const result = await repository.rotateFamilyKey(FAMILY, [])

    expect(result).toEqual({ keyVersion: 3, rotatedAgain: true, newSecretKey: 'SECRET_NEW_1' })
    const [first, second] = server.commits
    expect(first).toMatchObject({ public_key: 'CANDIDATE', secret_generation: 1 })
    expect(first).not.toHaveProperty('secret_change')
    expect(second).toMatchObject({ secret_change: true, secret_generation: 2 })
    expect(lib.rotations).toBe(1)
  })

  it('makes another new secret for a saved candidate whose own was lost with the tab', async () => {
    server.beforeCommit = () => new Error('closed')
    const options = { changeSecretKey: true }
    await repository.rotateFamilyKey(FAMILY, [], options).catch(() => undefined)
    const saved = candidates.saved.get(`${ME}:${FAMILY}`)!
    expect(saved).toMatchObject({ changesSecret: true, rotationId: 'rotation-1' })
    expect(saved).not.toHaveProperty('newSecretKey')

    server.beforeCommit = undefined
    const result = await repository.rotateFamilyKey(FAMILY, [], options)

    expect(result).toMatchObject({ rotatedAgain: false, newSecretKey: 'SECRET_NEW_2' })
    expect(currentSecret()).toBe('SECRET_NEW_2')
    expect(server.publicKey).toBe(saved.publicKey)
    expect(lib.rotations).toBe(1)
  })

  it.each([
    [false, 'SECRET_OTHER', 2],
    [true, 'SECRET_NEW_1', 3],
  ])(
    'seals the same candidate again when another admin replaced it (change: %s)',
    async (changeSecretKey, expected, generation) => {
      server.beforeCommit = () => {
        server.beforeCommit = undefined
        server.secret = wrapUnder('SECRET_OTHER', 2)
        return undefined
      }

      await repository.rotateFamilyKey(FAMILY, [], { changeSecretKey })

      expect(currentSecret()).toBe(expected)
      expect(server.secret?.secret_generation).toBe(generation)
      expect(server.commits).toHaveLength(2)
      expect(server.commits[0]!.public_key).toBe(server.commits[1]!.public_key)
      expect(lib.rotations).toBe(1)
    },
  )

  it('still returns the new secret when the answer to the commit was lost', async () => {
    stubFetch((url, init) => {
      const answer = handle(url, init)
      return url.endsWith('/rotation/commit') ? new Error('offline') : answer
    })

    await expect(
      repository.rotateFamilyKey(FAMILY, [], { changeSecretKey: true }),
    ).resolves.toMatchObject({ keyVersion: 2, newSecretKey: 'SECRET_NEW_1' })
    expect(currentSecret()).toBe('SECRET_NEW_1')
  })

  it('still returns the new secret when the answer to the change was lost', async () => {
    stubFetch((url, init) => {
      const answer = handle(url, init)
      return url.endsWith('/secret') ? new Error('offline') : answer
    })

    await expect(repository.changeSecretKey(FAMILY)).resolves.toBe('SECRET_NEW_1')
    expect(currentSecret()).toBe('SECRET_NEW_1')
  })

  it('reports a change that never reached the server', async () => {
    stubFetch((url, init) => (url.endsWith('/secret') ? new Error('offline') : handle(url, init)))

    await expect(repository.changeSecretKey(FAMILY)).rejects.toBeInstanceOf(ApiError)
    expect(currentSecret()).toBe('SECRET_1')
  })

  it('is replaced when someone left just before the rotation started', async () => {
    stubFetch((url, init) => {
      if (url.endsWith('/rotation') && init.method === 'POST') {
        server.rotationRequiredAt = '2026-12-15T10:00:00+07:00'
      }
      return handle(url, init)
    })

    await expect(repository.rotateFamilyKey(FAMILY, [])).resolves.toMatchObject({
      rotatedAgain: false,
      newSecretKey: 'SECRET_NEW_1',
    })
    expect(currentSecret()).toBe('SECRET_NEW_1')
  })

  it('refuses a check that a newer Secret Key overtook', async () => {
    const marks = new LocalFamilyKeyWatermark('test')
    const racing = new FamilyKeyRepositoryImpl({
      candidates,
      pins,
      watermark,
      secretWatermark: {
        get: (...args) => marks.get(...args),
        raise: async (owner, family, generation) => {
          // Another tab records generation 2 while this check is being recorded.
          await marks.raise(owner, family, 2)
          return marks.raise(owner, family, generation)
        },
      },
    })

    expect(failureOf(await racing.checkSecretKey(FAMILY, 'SECRET_1').catch((e) => e))).toEqual({
      reason: 'secretRolledBack',
      served: 1,
      accepted: 2,
    })
  })

  it('tells an admin who opens the key with it that a rotation is owed', async () => {
    server.rotationRequiredAt = '2026-12-15T10:00:00+07:00'

    await expect(
      repository.openFamilyKeyWithSecret(FAMILY, 'SECRET_1', null),
    ).resolves.toMatchObject({ rotationRequired: true })
  })

  it('does not report the key open after a sign-out meanwhile', async () => {
    const racing = new FamilyKeyRepositoryImpl({
      candidates,
      pins,
      watermark,
      followUps: {
        get: () => null,
        mark: async () => true,
        clear: async () => undefined,
        settle: async () => {
          keys.unlocked = false
          return false
        },
      },
    })

    const result = await racing.openFamilyKeyWithSecret(FAMILY, 'SECRET_1', null).catch((e) => e)
    expect(failureOf(result)).toEqual({ reason: 'keysChanged' })
  })

  describe('when the browser refuses to mark its generation', () => {
    const refusing = () =>
      new FamilyKeyRepositoryImpl({
        candidates,
        pins,
        watermark,
        secretWatermark: { get: () => 0, raise: async () => false },
      })

    it('opens nothing with it', async () => {
      server.wraps.delete(ME)

      const result = await refusing()
        .openFamilyKeyWithSecret(FAMILY, 'SECRET_1', null)
        .catch((e) => e)

      expect(failureOf(result)).toEqual({ reason: 'storageUnavailable' })
      expect(familyKeyring.get(FAMILY)).toBeNull()
    })

    it('refuses a check', async () => {
      const result = await refusing()
        .checkSecretKey(FAMILY, 'SECRET_1')
        .catch((e) => e)
      expect(failureOf(result)).toEqual({ reason: 'storageUnavailable' })
    })

    it('creates the family without keeping its key open', async () => {
      const { familyId, secretKey } = await refusing().createFamily('Keluarga')
      expect(secretKey).toBe('SECRET_NEW_1')
      expect(familyKeyring.get(familyId)).toBeNull()
    })

    it.each([
      ['a change', (it: FamilyKeyRepositoryImpl) => it.changeSecretKey(FAMILY)],
      [
        'a rotation',
        (it: FamilyKeyRepositoryImpl) => it.rotateFamilyKey(FAMILY, [], { changeSecretKey: true }),
      ],
    ])('hands over the new secret %s already installed', async (_name, run) => {
      const result = await run(refusing()).catch((e: unknown) => e)

      expect(failureOf(result)).toEqual({
        reason: 'storageUnavailable',
        newSecretKey: 'SECRET_NEW_1',
      })
      expect(currentSecret()).toBe('SECRET_NEW_1')
    })
  })
})
