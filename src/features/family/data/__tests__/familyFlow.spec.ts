import { prepareSessions, server, signInAs, type Person } from './realFamilyServer'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FamilyInviteRepositoryImpl } from '../FamilyInviteRepositoryImpl'
import { FamilyKeyRepositoryImpl } from '../FamilyKeyRepositoryImpl'
import { FamilyMemberRepositoryImpl } from '../FamilyMemberRepositoryImpl'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { FamilyInviteError, type JoinedFamily } from '../../domain/model/familyInvites'
import { FamilyKeyError } from '../../domain/model/familyKeys'
import type { RotationCandidate, RotationCandidateStore } from '../local/RotationCandidateStore'

/**
 * The family repositories on the real `@uangku/core-crypto` (WebCrypto, RSA-4096), against a fake
 * backend that only stores what it is given: two people on two devices, as the screens will use them.
 */
const signedIn = vi.hoisted(() => ({ session: null as unknown, userId: null as string | null }))
vi.mock('@/core/crypto/keyring', () => ({
  keyring: {
    get session() {
      return signedIn.session
    },
    get userId() {
      return signedIn.userId
    },
    get isUnlocked() {
      return signedIn.session !== null
    },
  },
}))

const memoryCandidates = (): RotationCandidateStore => {
  let saved: RotationCandidate | null = null
  return {
    get: async () => saved,
    put: async (_owner, candidate) => void (saved = structuredClone(candidate)),
    delete: async () => void (saved = null),
    deleteUpTo: async (_owner, _family, version) =>
      void (saved = saved && saved.keyVersion <= version ? null : saved),
  }
}

let keys: FamilyKeyRepositoryImpl
let invites: FamilyInviteRepositoryImpl
let members: FamilyMemberRepositoryImpl

/** Another person on their own device: nothing opened there before is open here. */
function as(person: Person) {
  familyKeyring.clear()
  Object.assign(signedIn, { session: person.session, userId: person.id })
  signInAs(person)
  keys = new FamilyKeyRepositoryImpl({ candidates: memoryCandidates() })
  invites = new FamilyInviteRepositoryImpl(keys)
  members = new FamilyMemberRepositoryImpl(keys)
}

async function verify(person: Person) {
  const { safetyNumber } = await keys.memberSafetyNumber(person.id)
  expect(keys.confirmSafetyNumber(person.id, safetyNumber)).toBe(true)
}

const nameOf = async (person: Person) =>
  (await members.getMembers(familyId)).find((member) => member.userId === person.id)!.name

let orata: Person
let utami: Person
let familyId: string
let secretKey: string

beforeAll(async () => {
  ;[orata, utami] = await prepareSessions()
}, 60_000)

describe('a family on two devices', { timeout: 120_000 }, () => {
  beforeEach(() => {
    server.install()
  })

  it('creates the family, invites by QR, and the invited person opens it at once', async () => {
    as(orata)
    const created = await keys.createFamily('Keluarga Orata')
    familyId = created.familyId
    secretKey = created.secretKey
    expect(secretKey).toMatch(/^UANGKU-/)
    await members.setDisplayName(familyId, 'Orata')
    const invitation = await invites.createInvite(familyId, {
      familyName: 'Keluarga Orata',
      inviterName: 'Orata',
      secretKey,
    })
    const { qrFrame, code, validUntil } = await invitation.current()
    expect(code).toHaveLength(8)
    expect(validUntil).toBeGreaterThan(Date.now())
    expect(server.everything()).not.toContain(secretKey)
    expect(server.everything()).not.toContain('Keluarga Orata')

    as(utami)
    await expect(invites.readInvite(qrFrame)).resolves.toMatchObject({
      familyName: 'Keluarga Orata',
      inviterName: 'Orata',
      memberCount: 1,
      hasSecretKey: true,
    })
    const joined: JoinedFamily = await invites.joinWithQr(qrFrame)
    expect(joined).toMatchObject({ familyId, keyOpened: true, failure: null, secretKey })
    expect(familyKeyring.get(familyId)?.keyVersion).toBe(1)

    // Her next device needs no Secret Key.
    as(utami)
    await expect(keys.openFamilyKey(familyId)).resolves.toMatchObject({ keyVersion: 1 })
  })

  it('shows the names of those whose keys were compared', async () => {
    as(utami)
    await members.setDisplayName(familyId, 'Utami')
    expect(await nameOf(utami)).toEqual({ state: 'shown', text: 'Utami' })
    expect(await nameOf(orata)).toEqual({ state: 'unverified', writerId: orata.id })
    expect((await members.getFamily(familyId)).name).toMatchObject({ state: 'unverified' })

    await verify(orata)
    expect(await nameOf(orata)).toEqual({ state: 'shown', text: 'Orata' })
    expect((await members.getFamily(familyId)).name).toEqual({
      state: 'shown',
      text: 'Keluarga Orata',
    })
  })

  it('rotates to a new key and Secret Key, and everyone kept still reads the names', async () => {
    as(orata)
    await verify(utami)
    const result = await keys.rotateFamilyKey(familyId, [utami.id], { changeSecretKey: true })
    expect(result).toMatchObject({ keyVersion: 2, rotatedAgain: false })
    expect(result.newSecretKey).toMatch(/^UANGKU-/)
    const former = await keys.checkSecretKey(familyId, secretKey).catch((e) => e)
    expect((former as FamilyKeyError).failure).toEqual({ reason: 'wrongSecretKey' })
    await expect(keys.checkSecretKey(familyId, result.newSecretKey!)).resolves.toBeUndefined()

    as(utami)
    expect(await nameOf(orata)).toEqual({ state: 'shown', text: 'Orata' })
    // The rotation signed her name; she signs it herself again, once.
    await expect(members.refreshOwnName(familyId)).resolves.toBe('resealed')
    await expect(members.refreshOwnName(familyId)).resolves.toBe('current')

    // The second rotation carries the Secret Key over without anyone typing it.
    as(orata)
    await expect(keys.rotateFamilyKey(familyId, [utami.id])).resolves.toMatchObject({
      keyVersion: 3,
      newSecretKey: null,
    })
    await expect(keys.checkSecretKey(familyId, result.newSecretKey!)).resolves.toBeUndefined()
    expect(await nameOf(utami)).toEqual({ state: 'shown', text: 'Utami' })
    secretKey = result.newSecretKey!
  })

  it('joins by typed code, then asks for the Secret Key', async () => {
    server.remove(utami)
    as(orata)
    const invitation = await invites.createInvite(familyId, {
      familyName: 'Keluarga Orata',
      inviterName: 'Orata',
      secretKey: null,
    })
    const { code } = await invitation.current()

    as(utami)
    await expect(invites.joinWithCode('?')).rejects.toEqual(new FamilyInviteError('codeInvalid'))
    const joined = await invites.joinWithCode(`${code.slice(0, 4)}-${code.slice(4)}`)
    expect(joined).toMatchObject({
      keyOpened: false,
      failure: { reason: 'pending' },
      hasSecretKey: true,
      secretKey: null,
    })
    await expect(
      keys.openFamilyKeyWithSecret(familyId, secretKey, joined.familyKeyFingerprint),
    ).resolves.toMatchObject({ keyVersion: 3 })
  })

  it('reports a join whose key did not open as a join', async () => {
    server.remove(utami)
    as(orata)
    const invitation = await invites.createInvite(familyId, {
      familyName: 'Keluarga Orata',
      inviterName: 'Orata',
      secretKey,
    })
    const { qrFrame } = await invitation.current()
    // The QR names the key it was made with; the family rotates before she joins.
    await keys.rotateFamilyKey(familyId, [])

    as(utami)
    const joined = await invites.joinWithQr(qrFrame)
    expect(joined).toMatchObject({
      keyOpened: false,
      failure: { reason: 'familyKeyMismatch' },
      secretKey,
    })
  })

  it('refuses to invite with a Secret Key that no longer opens the family', async () => {
    as(orata)
    await expect(
      invites.createInvite(familyId, {
        familyName: 'K',
        inviterName: 'O',
        secretKey: 'UANGKU-AAAAAA-AAAAAA-AAAAA-AAAAA-AAAAA',
      }),
    ).rejects.toMatchObject({ failure: { reason: 'wrongSecretKey' } })
  })

  it('turns away what is not an invitation, and one that is over', async () => {
    as(utami)
    await expect(invites.readInvite('https://example.com')).rejects.toMatchObject({
      reason: 'notAnInvite',
    })
    as(orata)
    const invitation = await invites.createInvite(familyId, {
      familyName: 'K',
      inviterName: 'O',
      secretKey: null,
    })
    const { qrFrame } = await invitation.current()
    server.invitation = null
    await expect(invites.readInvite(qrFrame)).rejects.toMatchObject({ reason: 'gone' })
    await expect(invitation.current(invitation.expiresAt)).rejects.toMatchObject({ reason: 'gone' })
  })
})
