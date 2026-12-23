import { beforeEach, describe, expect, it, vi } from 'vitest'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import { ApiError } from '@/core/network/ApiError'
import type { FamilyKeyRepository } from '../../domain/FamilyKeyRepository'
import { FamilyMemberRepositoryImpl } from '../FamilyMemberRepositoryImpl'
import { familyApi } from '../remote/familyApi'

const owner = vi.hoisted(() => ({ current: true }))
vi.mock('../owner', () => ({
  currentOwner: () => ({}),
  checkOwner: () => {
    if (!owner.current) throw new Error('another account')
  },
  codeOf: () => null,
}))
vi.mock('../remote/familyApi', () => ({
  familyApi: { leave: vi.fn<() => void>(), get: vi.fn<() => void>() },
}))

const refused = (status: number) => new ApiError(status, 'no')
const repository = () => new FamilyMemberRepositoryImpl({} as FamilyKeyRepository)

describe('leaveFamily', () => {
  const forget = vi.spyOn(familyKeyring, 'forget')

  beforeEach(() => {
    owner.current = true
    forget.mockClear()
    vi.mocked(familyApi.leave).mockReset()
    vi.mocked(familyApi.get).mockReset()
  })

  it('leaves the key of whoever signed in meanwhile alone', async () => {
    vi.mocked(familyApi.leave).mockImplementation(() => {
      owner.current = false
      return Promise.resolve({} as Awaited<ReturnType<typeof familyApi.leave>>)
    })

    await expect(repository().leaveFamily('f1')).rejects.toThrow('another account')
    expect(forget).not.toHaveBeenCalled()
  })

  it('counts a lost answer as left once the server no longer shows the family', async () => {
    vi.mocked(familyApi.leave).mockRejectedValue(refused(0))
    vi.mocked(familyApi.get).mockRejectedValue(refused(403))

    await repository().leaveFamily('f1')
    expect(forget).toHaveBeenCalledWith('f1')
  })

  it('fails while the user is still a member', async () => {
    vi.mocked(familyApi.leave).mockRejectedValue(refused(500))
    vi.mocked(familyApi.get).mockResolvedValue({} as Awaited<ReturnType<typeof familyApi.get>>)

    await expect(repository().leaveFamily('f1')).rejects.toMatchObject({ status: 500 })
    expect(forget).not.toHaveBeenCalled()
  })

  it('does not ask again about the last admin', async () => {
    vi.mocked(familyApi.leave).mockRejectedValue(refused(409))

    await expect(repository().leaveFamily('f1')).rejects.toMatchObject({ status: 409 })
    expect(familyApi.get).not.toHaveBeenCalled()
  })
})
