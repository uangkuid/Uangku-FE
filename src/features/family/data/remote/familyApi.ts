import { apiRequest } from '@/core/network/apiClient'
import type {
  CommitRotationRequest,
  CreateFamilyRequest,
  GrantMemberKeyRequest,
  MyFamilyKeyDto,
  PendingMemberKeyDto,
  RotationDto,
  RotationRecordPageDto,
  StagedRecordDto,
  UserKeysDto,
} from './dto'

const familyPath = (familyId: string) => `/family/${encodeURIComponent(familyId)}`

/** The most records the backend takes or gives at once (manifest page and staged batch). */
export const ROTATION_BATCH = 200

/**
 * The family key and rotation endpoints, like a Retrofit service interface. The other family
 * endpoints (invite, join, members, roles, revoke, leave) carry no crypto and are added with the
 * screens that use them.
 */
export const familyApi = {
  create(body: CreateFamilyRequest) {
    return apiRequest<unknown>('/family', { method: 'POST', body })
  },

  myKey(familyId: string) {
    return apiRequest<MyFamilyKeyDto>(`${familyPath(familyId)}/my-key`)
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
    })
  },

  rotationRecords(familyId: string, page: number) {
    return apiRequest<RotationRecordPageDto>(
      `${familyPath(familyId)}/rotation/records?page=${page}&per_page=${ROTATION_BATCH}`,
    )
  },

  stageRotationRecords(familyId: string, records: StagedRecordDto[]) {
    return apiRequest<{ staged: number }>(`${familyPath(familyId)}/rotation/records`, {
      method: 'POST',
      body: { records },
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
