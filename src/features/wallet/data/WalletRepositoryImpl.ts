import type { UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { fetchAllPages } from '@/core/network/pagination'
import type { UserWallet } from '../domain/model/UserWallet'
import type { WalletRepository } from '../domain/WalletRepository'
import { toUserWallet } from './remote/mappers'
import { walletApi } from './remote/walletApi'

export class WalletRepositoryImpl implements WalletRepository {
  /**
   * Every personal wallet with its current balance: the last snapshot's, or the starting balance
   * while there is no snapshot (§4.10). One wallet that does not open comes back with nulls rather
   * than failing the list. A snapshot that cannot be read fails the list, once every request has
   * settled, so that a Retry never runs alongside requests still on their way.
   */
  async getWallets(): Promise<UserWallet[]> {
    const session = keyring.session
    if (!session || !keyring.isUnlocked) throw new Error('The keys are locked')

    // A sign-out or another account changes the keys: no further request is made for this read.
    const checkOwner = () => {
      if (keyring.session !== session || !keyring.isUnlocked) throw new Error('The keys changed')
    }
    const dtos = await fetchAllPages((page) => {
      checkOwner()
      return walletApi.list(page)
    })
    checkOwner()
    const results = await Promise.allSettled(
      dtos.map(async (dto) => {
        const snapshot = (await walletApi.snapshot(dto.id)).data
        const [name, balance] = await Promise.all([
          open(session, dto.name),
          open(session, snapshot?.balance ?? dto.amount),
        ])
        return toUserWallet(dto, name, balance)
      }),
    )
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
    return results.map((result) => (result as PromiseFulfilledResult<UserWallet>).value)
  }
}

/** The plaintext of an envelope, or null when it does not open with these keys. */
async function open(session: UnlockedSession, envelope: string): Promise<string | null> {
  try {
    return await uangkuCrypto().openEnvelope(session, envelope)
  } catch {
    return null
  }
}
