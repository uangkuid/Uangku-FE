import { prepareSessions, server, signInAs, type Person } from './realFamilyServer'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FamilyInviteRepositoryImpl } from '../FamilyInviteRepositoryImpl'
import { FamilyKeyRepositoryImpl } from '../FamilyKeyRepositoryImpl'
import { FamilyMemberRepositoryImpl } from '../FamilyMemberRepositoryImpl'
import { WalletRepositoryImpl } from '@/features/wallet/data/WalletRepositoryImpl'
import { TransactionRepositoryImpl } from '@/features/transaction/data/TransactionRepositoryImpl'
import type { TransactionDraft } from '@/features/transaction/domain/model/UserTransaction'
import { FamilyEnvelopes } from '@/core/crypto/familyEnvelopes'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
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

/** The wallet repository of whoever is signed in. */
const wallets = () => new WalletRepositoryImpl((id) => keys.openFamilyKey(id))

/** The wallets and transactions of whoever is signed in, with the family wallets read. */
async function books(walletsRead = true) {
  const repository = wallets()
  const list = () => repository.getFamilyWallets(familyId)
  if (walletsRead) await list()
  const transactions = new TransactionRepositoryImpl(
    {
      read: (id, family) => repository.readBalance(id, family),
      stored: (id, revision) => repository.balanceStored(id, revision),
    },
    new FamilyEnvelopes((id) => keys.openFamilyKey(id)),
  )
  const read = () => transactions.getFamilyTransactions(familyId, '2026-01-01', '2026-12-31')
  return { list, transactions, read }
}

const spending = (walletId: string, amount: number, notes: string): TransactionDraft => ({
  id: crypto.randomUUID(),
  walletId,
  type: 'expense',
  typeId: 'spending',
  categoryId: 'food',
  categoryName: 'Food',
  subCategory: null,
  amount,
  notes,
  date: '2026-12-24',
})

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

/** Orata opens an invitation; the fake backend learns the code it would work out itself. */
async function invite(secret: string | null, at?: number) {
  const invitation = await invites.createInvite(familyId, {
    familyName: 'Keluarga Orata',
    inviterName: 'Orata',
    secretKey: secret,
  })
  const shown = await invitation.current(at)
  server.code = shown.code
  return { invitation, ...shown }
}

/** Utami joins with Orata's QR, and both compare each other's safety number. Leaves Orata signed in. */
async function utamiJoins() {
  as(orata)
  const { qrFrame } = await invite(secretKey)
  as(utami)
  expect((await invites.joinWithQr(qrFrame)).keyOpened).toBe(true)
  await verify(orata)
  await members.setDisplayName(familyId, 'Utami')
  as(orata)
  await verify(utami)
}

describe('a family on two devices', { timeout: 120_000 }, () => {
  // Each test starts from Orata's new family, so any of them runs on its own.
  beforeEach(async () => {
    localStorage.clear()
    server.install()
    as(orata)
    ;({ familyId, secretKey } = await keys.createFamily('Keluarga Orata'))
    await members.setDisplayName(familyId, 'Orata')
  }, 60_000)

  it('invites by QR, and the invited person opens the family at once', async () => {
    expect(secretKey).toMatch(/^UANGKU-/)
    // 10 seconds into a code's 30.
    const boundary = Math.ceil(Date.now() / 30_000) * 30_000
    const { qrFrame, code, validUntil } = await invite(secretKey, boundary + 10_000)
    expect(code).toHaveLength(8)
    expect(validUntil).toBe(boundary + 30_000)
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
    await utamiJoins()
    localStorage.clear()
    as(utami)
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

  it('does not show a name that a newer one overtook while it was opening', async () => {
    const library = uangkuCrypto()
    const open = library.openFamilyMemberName.bind(library)
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let reached = () => {}
    const opening = new Promise<void>((resolve) => (reached = resolve))
    const spy = vi
      .spyOn(library, 'openFamilyMemberName')
      .mockImplementationOnce(async (...args) => {
        reached()
        await held
        return open(...args)
      })
    const older = nameOf(orata)
    await opening

    await members.setDisplayName(familyId, 'Orata Baru')
    expect(await nameOf(orata)).toEqual({ state: 'shown', text: 'Orata Baru' })
    release()

    expect(await older).toEqual({ state: 'unverified', writerId: orata.id })
    spy.mockRestore()
  })

  it('rotates to a new key and Secret Key, and everyone kept still reads the names', async () => {
    await utamiJoins()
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
  })

  it('renames the family, and takes a member out before rotating', async () => {
    await utamiJoins()
    as(orata)
    await members.renameFamily(familyId, 'Keluarga Baru')
    await members.setAdmin(familyId, utami.id, true)
    expect(server.everything()).not.toContain('Keluarga Baru')

    as(utami)
    expect((await members.getFamily(familyId)).name).toEqual({
      state: 'shown',
      text: 'Keluarga Baru',
    })

    as(orata)
    await members.removeMember(familyId, utami.id)
    await keys.rotateFamilyKey(familyId, [])
    expect((await members.getFamily(familyId)).name).toEqual({
      state: 'shown',
      text: 'Keluarga Baru',
    })
    await expect(members.getMembers(familyId)).resolves.toHaveLength(1)

    await members.leaveFamily(familyId)
    expect(familyKeyring.get(familyId)).toBeNull()
  })

  it('shares a family wallet, which opens only for those who compared its writer', async () => {
    await utamiJoins()
    as(orata)
    const made = await wallets().createWallet('Uang Rumah', familyId)
    expect(server.everything()).not.toContain('Uang Rumah')

    as(utami)
    await expect(wallets().getFamilyWallets(familyId)).resolves.toEqual([])
    as(orata)
    await wallets().addMember(made.id, utami.id)

    as(utami)
    await expect(wallets().getFamilyWallets(familyId)).resolves.toMatchObject([
      { name: 'Uang Rumah', balance: 0, family: true, canManage: false, unverified: false },
    ])
    // On a device that never compared Orata's number, nothing Orata wrote opens.
    localStorage.clear()
    await expect(wallets().getFamilyWallets(familyId)).resolves.toMatchObject([
      { name: null, balance: null, unverified: true },
    ])
  })

  it('renames a family wallet after the family key was rotated', async () => {
    await utamiJoins()
    as(orata)
    const repository = wallets()
    const made = await repository.createWallet('Uang Rumah', familyId)
    await repository.addMember(made.id, utami.id)
    await keys.rotateFamilyKey(familyId, [utami.id])

    // Both envelopes were sealed again to the new key, before anything else writes them.
    as(utami)
    await expect(wallets().getFamilyWallets(familyId)).resolves.toMatchObject([
      { name: 'Uang Rumah', balance: 0, unverified: false },
    ])
    as(orata)
    await repository.renameWallet(made.id, 'Dapur')

    as(utami)
    await expect(wallets().getFamilyWallets(familyId)).resolves.toMatchObject([
      { name: 'Dapur', balance: 0, unverified: false },
    ])
  })

  it('keeps one book in a shared wallet, whoever writes in it', async () => {
    await utamiJoins()
    as(orata)
    const { id } = await wallets().createWallet('Uang Rumah', familyId)
    await wallets().addMember(id, utami.id)
    await (await books()).transactions.record(spending(id, 45_000, 'Warteg'))
    expect(server.everything()).not.toMatch(/Warteg|45000/)

    as(utami)
    // Her transactions may arrive before her wallets do.
    const hers = await books(false)
    const [warteg] = await hers.read()
    expect(warteg).toMatchObject({ amount: 45_000, notes: 'Warteg', recordedBy: orata.id })
    await hers.transactions.update(warteg!, {
      ...warteg!,
      amount: 50_000,
      notes: 'Warteg',
    })
    await hers.transactions.record(spending(id, 7_000, 'Es teh'))
    await expect(hers.list()).resolves.toMatchObject([{ balance: -57_000 }])

    // The key rotates: everything is sealed again, by Orata.
    as(orata)
    await keys.rotateFamilyKey(familyId, [utami.id])
    as(utami)
    const after = await books()
    const [first, second] = await after.read()
    expect(first).toMatchObject({ amount: 50_000, recordedBy: orata.id, unverified: false })
    expect(second).toMatchObject({ amount: 7_000, notes: 'Es teh', recordedBy: utami.id })
    await expect(after.transactions.remove(first!)).resolves.toBe(-7_000)

    // The rotation sealed Utami's own entry again in Orata's name, whom this device then forgets.
    localStorage.clear()
    await expect(after.read()).resolves.toMatchObject([{ amount: null, unverified: true }])

    // Nothing is built on the balance of someone whose number was never compared here.
    as(orata)
    const stranger = await books()
    await expect(stranger.read()).resolves.toMatchObject([{ amount: 7_000, unverified: false }])
    await expect(stranger.transactions.record(spending(id, 1, ''))).rejects.toMatchObject({
      reason: 'unverified',
    })
  })

  it('reads the family wallets again when the key rotates between the list and the key', async () => {
    await utamiJoins()
    as(orata)
    await wallets().createWallet('Uang Rumah', familyId)
    familyKeyring.clear()
    let rotated = false
    const repository = new WalletRepositoryImpl(async (id) => {
      if (!rotated) {
        rotated = true
        await keys.rotateFamilyKey(id, [utami.id])
      }
      await keys.openFamilyKey(id)
    })

    await expect(repository.getFamilyWallets(familyId)).resolves.toMatchObject([
      { name: 'Uang Rumah', balance: 0 },
    ])
  })

  it('joins by typed code, then asks for the Secret Key', async () => {
    const { code } = await invite(null)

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
    ).resolves.toMatchObject({ keyVersion: 1 })
  })

  it('refuses the code of another moment, and nobody joins', async () => {
    const { qrFrame } = await invite(secretKey)
    server.code = 'OTHER'

    as(utami)
    await expect(invites.joinWithQr(qrFrame)).rejects.toMatchObject({ reason: 'codeInvalid' })
    expect(server.members).toHaveLength(1)
  })

  it('reports a join whose key did not open as a join', async () => {
    const { qrFrame } = await invite(secretKey)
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
    await expect(invite('UANGKU-AAAAAA-AAAAAA-AAAAA-AAAAA-AAAAA')).rejects.toMatchObject({
      failure: { reason: 'wrongSecretKey' },
    })
  })

  it('turns away what is not an invitation, and one that is over', async () => {
    await expect(invites.readInvite('https://example.com')).rejects.toMatchObject({
      reason: 'notAnInvite',
    })
    const { invitation, qrFrame } = await invite(null)
    server.invitation = null
    await expect(invites.readInvite(qrFrame)).rejects.toMatchObject({ reason: 'gone' })
    await expect(invitation.current(invitation.expiresAt)).rejects.toMatchObject({ reason: 'gone' })
  })

  it('shows no code of an invitation closed while the code was made', async () => {
    const { invitation } = await invite(null)
    const pending = invitation.current()
    invitation.close()
    await expect(pending).rejects.toMatchObject({ reason: 'gone' })
  })
})
