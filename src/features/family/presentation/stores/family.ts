import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { useSessionStore } from '@/core/session/sessionStore'
import { familyInviteUseCases, familyKeyUseCases, familyMemberUseCases } from '../../di'
import { FamilyInviteError, type JoinedFamily } from '../../domain/model/familyInvites'
import { FamilyKeyError, type FamilyKeyState } from '../../domain/model/familyKeys'
import type { FamilyDetails, FamilyMember, OwnNameState } from '../../domain/model/familyMembers'
import type { RotationProgress } from '../../domain/model/familyKeys'
import { familySecrets } from '../familySecrets'
import { scannedInvite } from '../scannedInvite'

/**
 * - `idle`: nothing asked yet, or the user has no family.
 * - `loading`: opening the family key and reading the family.
 * - `locked`: the user is a member but holds no family key yet (`pending`): they enter the Family
 *   Secret Key, or wait for an admin to give them the key.
 * - `ready`: the key is open and the family and its members are read.
 * - `error`: it failed; `failure` says why and `load` tries again.
 */
export type FamilyStatus = 'idle' | 'loading' | 'locked' | 'ready' | 'error'

/**
 * The user's family from the backend, for every screen that shows it (each calls `load`), like the
 * `wallets` store does for wallets. Whether the user has a family, and their role in it, come from
 * the session (`GET /user`); this store opens the family key on this device and reads the family and
 * its members. Signing in does not open the key: the Family Secret Key, or an admin's grant, does.
 */
export const useFamilyStore = defineStore('family', () => {
  const session = useSessionStore()

  const familyId = computed(() => session.user?.family?.id ?? null)
  const role = computed(() => session.user?.family?.role ?? null)
  const hasFamily = computed(() => familyId.value !== null)
  const isAdmin = computed(() => role.value === 'Owner' || role.value === 'Admin')

  const status = ref<FamilyStatus>('idle')
  const keyState = shallowRef<FamilyKeyState | null>(null)
  const details = shallowRef<FamilyDetails | null>(null)
  const members = shallowRef<FamilyMember[]>([])
  const ownName = ref<OwnNameState | null>(null)
  /** What stopped the load, for `familyErrorCopy`. */
  const failure = shallowRef<unknown>(null)
  const locked = computed(() => status.value === 'locked')
  /** A rotation is running from this tab; `progress` is null until the first records are sealed. */
  const rotating = ref(false)
  const progress = shallowRef<RotationProgress | null>(null)
  /** The Family Secret Key is being replaced: the only copy of the new one is on its way. */
  const replacingSecret = ref(false)
  /** A change was saved but reading the family again failed: what is shown may be out of date. */
  const stale = ref(false)
  /** A new Family Secret Key waits in `familySecrets` for its Family Kit. */
  const secretWaiting = ref(false)

  let pending: Promise<void> | null = null
  /** Counts the families seen, so that an answer for the previous one is dropped. */
  let generation = 0

  function reset() {
    generation++
    pending = null
    status.value = 'idle'
    keyState.value = null
    details.value = null
    members.value = []
    ownName.value = null
    failure.value = null
    rotating.value = false
    progress.value = null
    secretWaiting.value = false
    replacingSecret.value = false
    stale.value = false
  }

  // A scanned invitation, or a Family Secret Key waiting for its kit, belongs to one account.
  watch(
    () => session.user?.id,
    () => {
      familySecrets.clear()
      scannedInvite.clear()
    },
    { flush: 'sync' },
  )

  // What was read belongs to one user's family: another account, a new or a left family starts over.
  watch(() => `${session.user?.id ?? ''}:${session.user?.family?.id ?? ''}`, reset, {
    flush: 'sync',
  })

  /** The family and its members, once the key is open. */
  async function read(id: string) {
    const [family, list] = await Promise.all([
      familyMemberUseCases.getFamily(id),
      familyMemberUseCases.getMembers(id),
    ])
    // Signing the user's own name again is housekeeping: it must not hide the family when it fails.
    const own = await familyMemberUseCases.refreshOwnName(id).catch(() => null)
    return { family, list, own }
  }

  /** Runs `task` as this family's load, and settles `status`. Never rejects. */
  function run(task: (id: string) => Promise<void>): Promise<void> {
    const id = familyId.value
    if (!id) return Promise.resolve()
    const asked = generation
    status.value = 'loading'
    failure.value = null
    const request: Promise<void> = task(id)
      .then(
        () => {
          if (asked === generation) status.value = 'ready'
        },
        (error: unknown) => {
          if (asked !== generation) return
          if (error instanceof FamilyKeyError && error.failure.reason === 'pending') {
            status.value = 'locked'
            return
          }
          failure.value = error
          status.value = 'error'
        },
      )
      .finally(() => {
        if (pending === request) pending = null
      })
    pending = request
    return request
  }

  async function openAndRead(id: string, open: () => Promise<FamilyKeyState>) {
    const asked = generation
    const state = await open()
    const { family, list, own } = await read(id)
    if (asked !== generation) return
    keyState.value = state
    details.value = family
    members.value = list
    ownName.value = own
    stale.value = false
  }

  /** Reads again after a change the server took: a failure here is not the change's. */
  async function reread(read: () => Promise<void>): Promise<void> {
    const asked = generation
    try {
      await read()
    } catch {
      if (asked === generation) stale.value = true
    }
  }

  /**
   * Opens the family key and reads the family, unless that is done or on its way. After an error it
   * tries again; a locked family stays locked until `unlockWithSecret` (or `reload`, once an admin
   * has given the key).
   */
  function load(): Promise<void> {
    if (pending) return pending
    if (status.value === 'ready' && stale.value) return refresh().catch(() => undefined)
    if (status.value === 'ready' || status.value === 'locked') return Promise.resolve()
    return run((id) => openAndRead(id, () => familyKeyUseCases.openFamilyKey(id)))
  }

  /** Reads everything again, e.g. after an admin gave the key or the user pressed Retry. */
  function reload(): Promise<void> {
    if (pending) return pending
    status.value = 'idle'
    return load()
  }

  /**
   * Opens the family key with the Family Secret Key. A wrong key (`FamilyKeyError`, `wrongSecretKey`)
   * and every other refusal reject, for the sheet to show with `familyErrorCopy`; once the key is open
   * the family is read, and a failure there only sets `error`.
   */
  async function unlockWithSecret(secretKey: string, fingerprint?: string | null): Promise<void> {
    const id = familyId.value
    if (!id) throw new Error('The user has no family.')
    const asked = generation
    // A Secret Key from a QR names the family key it was made for.
    const expected: [string?] = fingerprint ? [fingerprint] : []
    const state = await familyKeyUseCases.openFamilyKeyWithSecret(id, secretKey, ...expected)
    if (asked !== generation) return
    keyState.value = state
    await run((current) => openAndRead(current, () => Promise.resolve(state)))
  }

  /** Counts the member reads, so that a slow older one never replaces a newer one. */
  let membersReads = 0

  /** Reads the members again, e.g. after a safety number was confirmed or a key was given. */
  async function refreshMembers(): Promise<void> {
    const id = familyId.value
    if (!id || status.value !== 'ready') return
    const asked = generation
    const read = ++membersReads
    const [family, list] = await Promise.all([
      familyMemberUseCases.getFamily(id),
      familyMemberUseCases.getMembers(id),
    ])
    if (asked !== generation || read !== membersReads) return
    details.value = family
    members.value = list
    stale.value = false
  }

  /**
   * Seals the user's own name for the family (`nameNeeded` asks for it). Rejects when it cannot; the
   * name shows once the members are read again.
   */
  async function saveOwnName(name: string): Promise<void> {
    const id = familyId.value
    if (!id) throw new Error('The user has no family.')
    const asked = generation
    await familyMemberUseCases.setDisplayName(id, name)
    // The user or the family changed meanwhile: that one's prompt is not answered by this write.
    if (asked !== generation) return
    ownName.value = 'current'
    await refreshMembers().catch(() => undefined)
  }

  /**
   * Wraps the family key for the pending members whose keys are verified here, then reads the members
   * again. Returns how many were given it. Admins only; the server refuses anyone else.
   */
  async function grantPending(): Promise<number> {
    const id = familyId.value
    if (!id) throw new Error('The user has no family.')
    try {
      const granted = await familyKeyUseCases.grantPendingMembers(id)
      return granted.length
    } finally {
      // Also after a failure partway: earlier members may have been given the key already.
      await refreshMembers().catch(() => undefined)
    }
  }

  /** Reads the key and the family again without a loading screen, e.g. after a rotation. */
  async function refresh(): Promise<void> {
    const id = familyId.value
    if (!id) return
    if (status.value !== 'ready') return reload()
    await openAndRead(id, () => familyKeyUseCases.openFamilyKey(id))
  }

  function requireFamily(): string {
    const id = familyId.value
    if (!id) throw new Error('The user has no family.')
    return id
  }

  /** Keeps a new Family Secret Key for the Family Kit: it exists nowhere else. */
  function keepSecret(secretKey: string) {
    const name = details.value?.name
    familySecrets.secretKey = secretKey
    familySecrets.familyName = name?.state === 'shown' ? name.text : 'Your family'
    familySecrets.replaced = true
    secretWaiting.value = true
  }

  /**
   * Runs a step that may make a new Family Secret Key. It is kept for the kit even when the step
   * then fails for this device (`storageUnavailable` after the server took it).
   */
  async function withNewSecret(step: () => Promise<string | null>) {
    const asked = generation
    try {
      const secretKey = await step()
      if (secretKey && asked === generation) keepSecret(secretKey)
    } catch (error) {
      if (
        error instanceof FamilyKeyError &&
        error.failure.reason === 'storageUnavailable' &&
        error.failure.newSecretKey &&
        asked === generation
      ) {
        keepSecret(error.failure.newSecretKey)
      }
      throw error
    }
  }

  /**
   * Rotates the family key, keeping it for the members who hold it now; who waits for the key still
   * does afterwards. Admins only.
   */
  async function rotate(): Promise<void> {
    const id = requireFamily()
    if (rotating.value) return
    const asked = generation
    rotating.value = true
    progress.value = null
    try {
      await withNewSecret(async () => {
        // Read now: whoever was just removed must not be given the new key.
        const list = await familyMemberUseCases.getMembers(id)
        const kept = list
          .filter((member) => member.keyStatus === 'granted' && member.userId !== session.user?.id)
          .map((member) => member.userId)
        const result = await familyKeyUseCases.rotateFamilyKey(id, kept, {
          onProgress: (now) => {
            if (asked === generation) progress.value = now
          },
        })
        return result.newSecretKey
      })
      await reread(refresh)
    } finally {
      if (asked === generation) rotating.value = false
    }
  }

  /** Replaces the Family Secret Key without rotating. Admins only. */
  async function changeSecretKey(): Promise<void> {
    const id = requireFamily()
    if (replacingSecret.value) return
    const asked = generation
    replacingSecret.value = true
    try {
      await withNewSecret(() => familyKeyUseCases.changeSecretKey(id))
    } finally {
      if (asked === generation) replacingSecret.value = false
    }
  }

  /** Cancels whichever rotation is running; only on the user's confirmation. */
  async function abortRotation(): Promise<void> {
    await familyKeyUseCases.abortRotation(requireFamily())
  }

  async function rename(name: string): Promise<void> {
    await familyMemberUseCases.renameFamily(requireFamily(), name)
    await reread(refresh)
  }

  /** Leaves the family: the session says so at once, and every store starts over. */
  async function leave(): Promise<void> {
    const id = requireFamily()
    const userId = session.user!.id
    const asked = generation
    await familyMemberUseCases.leaveFamily(id)
    // Signed in again or in another family meanwhile: the answer is about neither.
    if (asked !== generation) return
    familyKeyring.forget(id)
    session.setFamily(userId, null)
  }

  /** Takes a member out; the caller rotates the key next. */
  async function removeMember(userId: string): Promise<void> {
    await familyMemberUseCases.removeMember(requireFamily(), userId)
    await reread(refresh)
  }

  async function setAdmin(userId: string, admin: boolean): Promise<void> {
    await familyMemberUseCases.setAdmin(requireFamily(), userId, admin)
    await reread(refreshMembers)
  }

  /**
   * Makes the user's family: the keys and the Family Secret Key on this device, then the family and
   * the user's own name sealed to it. The Family Secret Key waits in `familySecrets` for the Family
   * Kit, which is the only place it is ever shown. Rejects, with the family not made, when the user has
   * one already or a step fails; once the family exists it never rejects, since making another would
   * be refused. The user's own name is sealed in the background.
   */
  async function create(name: string): Promise<string> {
    const user = session.user
    if (!user) throw new Error('Not signed in.')
    if (user.family) throw new FamilyInviteError('alreadyInFamily')

    const created = await familyKeyUseCases.createFamily(name)
    // The family exists on the server now: the session says so before anything else can fail.
    session.setFamily(user.id, { id: created.familyId, role: 'Owner' })
    if (session.user?.id !== user.id) return created.familyId
    familySecrets.secretKey = created.secretKey
    familySecrets.familyName = name.trim()

    // The user's own name is for the others to read, and it can wait: the kit must not hang on a
    // request that stalls. If it cannot be sealed (the browser would not record the key version, say)
    // the Family screen asks for it later (`nameNeeded`).
    void familyMemberUseCases.setDisplayName(created.familyId, user.name).catch(() => undefined)
    return created.familyId
  }

  /**
   * Joins the family that an invite code belongs to. Rejects, with nothing joined, when the user has a
   * family already or the server refuses the code (`FamilyInviteError`). Once the server accepts, the
   * user is a member and the session says so; whether the family key opened is in the answer, and
   * when it did not, the Family screen asks for the Family Secret Key or waits for an admin's grant.
   */
  function join(code: string): Promise<JoinedFamily> {
    return joinBy(() => familyInviteUseCases.joinWithCode(code))
  }

  /** Like `join`, with a scanned QR, which may open the family key at once. */
  function joinWithQr(qrFrame: string): Promise<JoinedFamily> {
    return joinBy(() => familyInviteUseCases.joinWithQr(qrFrame))
  }

  async function joinBy(request: () => Promise<JoinedFamily>): Promise<JoinedFamily> {
    const user = session.user
    if (!user) throw new Error('Not signed in.')
    if (user.family) throw new FamilyInviteError('alreadyInFamily')

    const joined = await request()
    // Joining again would be refused: the session records it before anything else can fail.
    session.setFamily(user.id, { id: joined.familyId, role: joined.role })
    // The user's own name is for the others to read; it defaults to the account's (the Family screen
    // asks for it later when this cannot be sealed, or while the key is not open yet).
    if (joined.keyOpened) {
      void familyMemberUseCases.setDisplayName(joined.familyId, user.name).catch(() => undefined)
    }
    return joined
  }

  return {
    familyId,
    role,
    hasFamily,
    isAdmin,
    status,
    locked,
    keyState,
    details,
    members,
    ownName,
    failure,
    load,
    reload,
    unlockWithSecret,
    refreshMembers,
    saveOwnName,
    grantPending,
    rotating,
    progress,
    secretWaiting,
    replacingSecret,
    stale,
    refresh,
    rotate,
    changeSecretKey,
    abortRotation,
    rename,
    leave,
    removeMember,
    setAdmin,
    create,
    join,
    joinWithQr,
  }
})
