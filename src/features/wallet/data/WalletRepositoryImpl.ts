import type { UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { uangkuCrypto } from '@/core/crypto/uangkuCrypto'
import { fetchAllPages } from '@/core/network/pagination'
import type { UserWallet } from '../domain/model/UserWallet'
import type { WalletRepository } from '../domain/WalletRepository'
import { toUserWallet } from './remote/mappers'
import { walletApi } from './remote/walletApi'

/** What a new wallet starts with: whole rupiah as text (`docs/api-contract.md` §3.3). */
const STARTING_BALANCE = '0'

export class WalletRepositoryImpl implements WalletRepository {
  /**
   * Every personal wallet with its current balance: the last snapshot's, or the starting balance
   * while there is no snapshot (§4.10). One wallet that does not open comes back with nulls rather
   * than failing the list. A snapshot that cannot be read fails the list, once every request has
   * settled, so that a Retry never runs alongside requests still on their way.
   */
  async getWallets(): Promise<UserWallet[]> {
    const session = unlockedSession()

    // A sign-out or another account changes the keys: no further request is made for this read.
    const dtos = await fetchAllPages((page) => {
      checkOwner(session)
      return walletApi.list(page)
    })
    checkOwner(session)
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

  /**
   * Seals the name and the starting balance to the user's own public key, so that the server only
   * ever holds ciphertext, and keeps the plaintext it already knows rather than reading it back.
   */
  async createWallet(name: string): Promise<UserWallet> {
    const session = unlockedSession()
    const publicKey = keyring.publicKey
    if (!publicKey) throw new Error('The keys are locked')
    const crypto = uangkuCrypto()
    const [sealedName, sealedAmount] = await Promise.all([
      crypto.sealEnvelope(publicKey, name),
      crypto.sealEnvelope(publicKey, STARTING_BALANCE),
    ])
    // The request takes the access token of whoever is signed in when it goes out: never send
    // ciphertext sealed to another account's key under this one's token.
    checkOwner(session)
    const created = (await walletApi.create({ name: sealedName, amount: sealedAmount })).data
    return {
      id: created.id,
      name,
      balance: 0,
      family: false,
      sleeping: false,
      createdAt: new Date().toISOString(),
    }
  }

  async renameWallet(id: string, name: string): Promise<void> {
    const session = unlockedSession()
    const publicKey = keyring.publicKey
    if (!publicKey) throw new Error('The keys are locked')
    const sealedName = await uangkuCrypto().sealEnvelope(publicKey, name)
    checkOwner(session)
    await walletApi.rename(id, { name: sealedName })
  }

  async setWalletSleeping(id: string, sleeping: boolean): Promise<void> {
    await walletApi.setStatus(id, { status: sleeping ? 'inactive' : 'active' })
  }
}

/** The keys of the signed-in user; wallets are sealed and opened with them. */
function unlockedSession(): UnlockedSession {
  const session = keyring.session
  if (!session || !keyring.isUnlocked) throw new Error('The keys are locked')
  return session
}

/** A sign-out or another account changes the keys: nothing more is sent for what was started. */
function checkOwner(session: UnlockedSession) {
  if (keyring.session !== session || !keyring.isUnlocked) throw new Error('The keys changed')
}

/** The plaintext of an envelope, or null when it does not open with these keys. */
async function open(session: UnlockedSession, envelope: string): Promise<string | null> {
  try {
    return await uangkuCrypto().openEnvelope(session, envelope)
  } catch {
    return null
  }
}
