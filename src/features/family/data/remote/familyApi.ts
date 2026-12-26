import { apiRequest } from '@/core/network/apiClient'
import type {
  ChangeSecretRequest,
  CommitRotationRequest,
  CreateFamilyRequest,
  FamilyDto,
  FamilyMemberDto,
  GrantMemberKeyRequest,
  InviteDto,
  InvitePreviewDto,
  InviteRequest,
  JoinedFamilyDto,
  JoinFamilyRequest,
  MyFamilyKeyDto,
  PendingMemberKeyDto,
  RenameFamilyRequest,
  RotationDto,
  RotationRecordPageDto,
  SecretWrapDto,
  SelfGrantRequest,
  StagedRecordDto,
  UpdateProfileRequest,
  UserKeysDto,
} from './dto'

const familyPath = (familyId: string) => `/family/${encodeURIComponent(familyId)}`

/** The most records the backend takes or gives at once (manifest page and staged batch). */
export const ROTATION_BATCH = 200

/**
 * The family endpoints, like a Retrofit service interface.
 *
 * Those with `timeout: null` give or publish something that exists only once: a new Family Secret
 * Key, the key of an invitation, a rotation's id. Giving up on their answer could lose it.
 */
export const familyApi = {
  create(body: CreateFamilyRequest) {
    return apiRequest<unknown>('/family', { method: 'POST', body, timeout: null })
  },

  get(familyId: string) {
    return apiRequest<FamilyDto>(familyPath(familyId))
  },

  members(familyId: string, page: number) {
    return apiRequest<FamilyMemberDto[]>(`${familyPath(familyId)}/member?page=${page}`)
  },

  admins(familyId: string, page: number) {
    return apiRequest<FamilyMemberDto[]>(`${familyPath(familyId)}/admin?page=${page}`)
  },

  rename(familyId: string, body: RenameFamilyRequest) {
    return apiRequest<{ revision: number }>(familyPath(familyId), { method: 'PUT', body })
  },

  leave(familyId: string) {
    return apiRequest<null>(`${familyPath(familyId)}/leave`, { method: 'POST' })
  },

  revokeMember(familyId: string, userId: string) {
    return apiRequest<null>(`${familyPath(familyId)}/member/${encodeURIComponent(userId)}/revoke`, {
      method: 'POST',
    })
  },

  grantAdmin(familyId: string, userId: string) {
    return apiRequest<null>(`${familyPath(familyId)}/admin`, {
      method: 'POST',
      body: { user_id: userId },
    })
  },

  revokeAdmin(familyId: string, userId: string) {
    return apiRequest<null>(`${familyPath(familyId)}/admin/${encodeURIComponent(userId)}/revoke`, {
      method: 'POST',
    })
  },

  updateProfile(familyId: string, body: UpdateProfileRequest) {
    return apiRequest<{ revision: number }>(`${familyPath(familyId)}/profile`, {
      method: 'PUT',
      body,
    })
  },

  invite(familyId: string, body: InviteRequest) {
    return apiRequest<InviteDto>(`${familyPath(familyId)}/invite`, { method: 'POST', body })
  },

  invitePreview(invitationId: string) {
    return apiRequest<InvitePreviewDto>(
      `/family/invite/${encodeURIComponent(invitationId)}/preview`,
    )
  },

  join(body: JoinFamilyRequest) {
    return apiRequest<JoinedFamilyDto>('/family/join', { method: 'POST', body, timeout: null })
  },

  myKey(familyId: string) {
    return apiRequest<MyFamilyKeyDto>(`${familyPath(familyId)}/my-key`)
  },

  selfGrant(familyId: string, body: SelfGrantRequest) {
    return apiRequest<null>(`${familyPath(familyId)}/my-key`, { method: 'POST', body })
  },

  secretWrap(familyId: string) {
    return apiRequest<SecretWrapDto>(`${familyPath(familyId)}/secret-wrap`)
  },

  changeSecret(familyId: string, body: ChangeSecretRequest) {
    return apiRequest<{ secret_generation: number }>(`${familyPath(familyId)}/secret`, {
      method: 'PUT',
      body,
      timeout: null,
    })
  },

  pendingKeys(familyId: string) {
    return apiRequest<PendingMemberKeyDto[]>(`${familyPath(familyId)}/pending-keys`)
  },

  grantMemberKey(familyId: string, body: GrantMemberKeyRequest) {
    return apiRequest<null>(`${familyPath(familyId)}/member-key`, { method: 'POST', body })
  },

  userKeys(userId: string) {
    return apiRequest<UserKeysDto>(`/user/${encodeURIComponent(userId)}/keys`)
  },

  startRotation(familyId: string, keyVersion: number) {
    return apiRequest<RotationDto>(`${familyPath(familyId)}/rotation`, {
      method: 'POST',
      body: { key_version: keyVersion },
      timeout: null,
    })
  },

  rotationRecords(familyId: string, page: number) {
    return apiRequest<RotationRecordPageDto>(
      `${familyPath(familyId)}/rotation/records?page=${page}&per_page=${ROTATION_BATCH}`,
    )
  },

  stageRotationRecords(familyId: string, rotationId: string, records: StagedRecordDto[]) {
    return apiRequest<{ staged: number }>(`${familyPath(familyId)}/rotation/records`, {
      method: 'POST',
      body: { rotation_id: rotationId, records },
    })
  },

  commitRotation(familyId: string, body: CommitRotationRequest) {
    return apiRequest<{ key_version: number }>(`${familyPath(familyId)}/rotation/commit`, {
      method: 'POST',
      body,
    })
  },

  abortRotation(familyId: string) {
    return apiRequest<null>(`${familyPath(familyId)}/rotation`, { method: 'DELETE' })
  },
}
