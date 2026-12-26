export interface JournalLine {
  accountId: string
  /** Whole rupiah: positive is a debit, negative a credit. */
  amount: number
}

export type JournalSource = 'opening' | 'transaction' | 'transfer'

export interface JournalEntry {
  id: string
  /** `YYYY-MM-DD` */
  date: string
  source: JournalSource
  /** What it was made from: none for an opening balance, both sides for a matched transfer. */
  transactionIds: string[]
  /** ISO 8601, to order the entries of a day. */
  recordedAt: string
  notes: string
  lines: JournalLine[]
}

/** The one way to make an entry: fails when its debits and credits differ. */
export function journalEntry(entry: JournalEntry): JournalEntry {
  const sum = entry.lines.reduce((total, { amount }) => total + amount, 0)
  if (sum !== 0) throw new Error(`Journal entry ${entry.id} is out of balance`)
  return entry
}
