import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/core/network/ApiError'
import type { FamilyKeyRepository } from '../../FamilyKeyRepository'
import { FamilyInviteError } from '../../model/familyInvites'
import { createFamilyUseCase } from '../familyKeys'

function repository(createFamily: FamilyKeyRepository['createFamily']) {
  return { createFamily } as FamilyKeyRepository
}

describe('createFamilyUseCase', () => {
  it('trims the name before the family is made', async () => {
    const createFamily = vi
      .fn<FamilyKeyRepository['createFamily']>()
      .mockResolvedValue({ familyId: 'f1', secretKey: 'KEY' })

    await expect(createFamilyUseCase(repository(createFamily))('  Keluarga ')).resolves.toEqual({
      familyId: 'f1',
      secretKey: 'KEY',
    })

    expect(createFamily).toHaveBeenCalledWith('Keluarga')
  })

  it('reports a user who has a family already as one who is in a family', async () => {
    const refused = new ApiError(400, 'Users cannot create more than one family.')
    const create = createFamilyUseCase(repository(() => Promise.reject(refused)))

    await expect(create('Keluarga')).rejects.toEqual(new FamilyInviteError('alreadyInFamily'))
  })

  it('passes every other failure on', async () => {
    const offline = new ApiError(0, 'Failed to fetch')
    const create = createFamilyUseCase(repository(() => Promise.reject(offline)))

    await expect(create('Keluarga')).rejects.toBe(offline)
  })
})
