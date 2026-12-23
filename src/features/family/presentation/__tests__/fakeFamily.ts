import { vi } from 'vitest'
import type {
  CreatedFamily,
  FamilyKeyState,
  MemberSafetyNumber,
  OwnSafetyNumber,
  RotationOptions,
  RotationResult,
} from '../../domain/model/familyKeys'
import type {
  FamilyInvitation,
  InviteCode,
  InvitePreview,
  JoinedFamily,
  NewInvite,
} from '../../domain/model/familyInvites'
import type { FamilyDetails, FamilyMember } from '../../domain/model/familyMembers'

export const KEY_STATE: FamilyKeyState = {
  familyId: 'f1',
  keyVersion: 1,
  rotationRequired: false,
  hasSecretKey: true,
  secretGeneration: 1,
}

export const DETAILS: FamilyDetails = {
  id: 'f1',
  name: { state: 'shown', text: 'Oratakashi Family' },
  memberCount: 2,
  hasSecretKey: true,
  rotationRequired: false,
}

export const MEMBERS: FamilyMember[] = [
  {
    userId: 'u1',
    name: { state: 'shown', text: 'Orata' },
    avatar: null,
    role: 'Owner',
    keyStatus: 'granted',
    joinedAt: '2026-12-01T00:00:00Z',
  },
  {
    userId: 'u2',
    name: { state: 'shown', text: 'Utami' },
    avatar: null,
    role: 'Member',
    keyStatus: 'granted',
    joinedAt: '2026-12-02T00:00:00Z',
  },
]

/** A join that the server accepted and that opened the family key. */
export const JOINED: JoinedFamily = {
  familyId: 'f1',
  role: 'Member',
  keyOpened: true,
  failure: null,
  hasSecretKey: true,
  secretKey: null,
  familyKeyFingerprint: null,
}

/** An open invitation whose code changes with the half minute, as the real one does. */
export function fakeInvitation(familyId: string, lasts = 300_000): FamilyInvitation {
  const expiresAt = Date.now() + lasts
  const invitation = {
    id: 'invite-1',
    familyId,
    expiresAt,
    current: vi.fn<(now?: number) => Promise<InviteCode>>((now = Date.now()) => {
      const step = Math.floor(now / 30_000)
      return Promise.resolve({
        code: `ABCD${String(step % 10000).padStart(4, '0')}`,
        qrFrame: `uangku-invite:${step}`,
        validUntil: Math.min((step + 1) * 30_000, expiresAt),
      })
    }),
    close: vi.fn<() => void>(),
  }
  return invitation
}

/**
 * Stand-ins for `features/family/di`, with a family that opens: a test mocks that module with them
 * (`vi.mock('@/features/family/di', () => …)`) and overrides what it needs.
 */
export function fakeFamilyUseCases() {
  return {
    familyKeyUseCases: {
      createFamily: vi
        .fn<(name: string) => Promise<CreatedFamily>>()
        .mockResolvedValue({ familyId: 'f-new', secretKey: 'UANGKU-F3WN-P8LC-J6Y-2DA' }),
      openFamilyKey: vi
        .fn<(familyId: string) => Promise<FamilyKeyState>>()
        .mockResolvedValue(KEY_STATE),
      memberSafetyNumber: vi
        .fn<(userId: string) => Promise<MemberSafetyNumber>>()
        .mockImplementation((userId) =>
          Promise.resolve({
            userId,
            safetyNumber: '11111 22222 33333 44444 55555 66666 77777 88888 99999 00000 12345 67890',
            qrPayload: 'qr',
            status: 'unverified',
          }),
        ),
      ownSafetyNumber: vi.fn<() => Promise<OwnSafetyNumber>>().mockResolvedValue({
        safetyNumber: '54321 09876 87654 76543 65432 54321 43210 32109 21098 10987 09876 98765',
        qrPayload: 'own-qr',
      }),
      confirmSafetyNumber: vi
        .fn<(userId: string, safetyNumber: string) => boolean>()
        .mockReturnValue(true),
      grantPendingMembers: vi.fn<(familyId: string) => Promise<string[]>>().mockResolvedValue([]),
      rotateFamilyKey: vi
        .fn<
          (
            familyId: string,
            memberIds: string[],
            options?: RotationOptions,
          ) => Promise<RotationResult>
        >()
        .mockResolvedValue({ keyVersion: 2, rotatedAgain: false, newSecretKey: null }),
      changeSecretKey: vi
        .fn<(familyId: string) => Promise<string>>()
        .mockResolvedValue('UANGKU-N3WK-EY000-00000-00000-00000'),
      abortRotation: vi.fn<(familyId: string) => Promise<void>>().mockResolvedValue(undefined),
      openFamilyKeyWithSecret: vi
        .fn<(familyId: string, secretKey: string) => Promise<FamilyKeyState>>()
        .mockResolvedValue(KEY_STATE),
    },
    familyInviteUseCases: {
      createInvite: vi
        .fn<(familyId: string, invite: NewInvite) => Promise<FamilyInvitation>>()
        .mockImplementation((familyId) => Promise.resolve(fakeInvitation(familyId))),
      readInvite: vi.fn<(qrFrame: string) => Promise<InvitePreview>>(),
      joinWithQr: vi.fn<(qrFrame: string) => Promise<JoinedFamily>>(),
      joinWithCode: vi
        .fn<(code: string) => Promise<JoinedFamily>>()
        .mockResolvedValue({ ...JOINED }),
    },
    familyMemberUseCases: {
      setDisplayName: vi
        .fn<(familyId: string, name: string) => Promise<void>>()
        .mockResolvedValue(undefined),
      getFamily: vi.fn<(familyId: string) => Promise<FamilyDetails>>().mockResolvedValue(DETAILS),
      getMembers: vi.fn<(familyId: string) => Promise<FamilyMember[]>>().mockResolvedValue(MEMBERS),
      refreshOwnName: vi
        .fn<(familyId: string) => Promise<'current' | 'resealed' | 'nameNeeded'>>()
        .mockResolvedValue('current'),
      renameFamily: vi
        .fn<(familyId: string, name: string) => Promise<void>>()
        .mockResolvedValue(undefined),
      leaveFamily: vi.fn<(familyId: string) => Promise<void>>().mockResolvedValue(undefined),
      removeMember: vi
        .fn<(familyId: string, userId: string) => Promise<void>>()
        .mockResolvedValue(undefined),
      setAdmin: vi
        .fn<(familyId: string, userId: string, admin: boolean) => Promise<void>>()
        .mockResolvedValue(undefined),
    },
  }
}
