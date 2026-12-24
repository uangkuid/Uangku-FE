export type TransactionFailure =
  /** Another device changed or deleted it first. */
  | 'changed'
  /** An earlier try reached the backend, although its answer did not arrive. */
  | 'alreadySaved'
  /** The wallet's balance kept changing while this was being saved. */
  | 'busy'
  /** The balance would be too large to be exact. */
  | 'tooLarge'
  /** A member whose keys are not verified on this device wrote the wallet's last balance. */
  | 'unverified'

/** Why a transaction was not saved, changed or deleted. */
export class TransactionError extends Error {
  constructor(readonly reason: TransactionFailure) {
    super(reason)
    this.name = 'TransactionError'
  }
}
