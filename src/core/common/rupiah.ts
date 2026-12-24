const digits = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

/** `10000000` → `10.000.000`, for places that draw "Rp" on their own. */
export function formatDigits(amount: number) {
  return digits.format(amount)
}

/** `10000000` → `Rp 10.000.000` */
export function formatRupiah(amount: number) {
  return `Rp ${formatDigits(amount)}`
}

/** `-5000` → `−Rp 5.000`, `5000` → `+Rp 5.000` */
export function formatSignedRupiah(amount: number) {
  return `${amount < 0 ? '−' : '+'}${formatRupiah(Math.abs(amount))}`
}

const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })

/** `3100000` → `3,1 jt`, for places too narrow for every digit. */
export function formatCompact(amount: number) {
  return `${amount < 0 ? '−' : ''}${compact.format(Math.abs(amount))}`
}

/**
 * An amount as the apps seal it: whole rupiah written as an integer, `-` for a negative one
 * (`docs/api-contract.md` §3.3). Anything else, or a number too big to be exact, reads as null.
 */
export function parseRupiah(plaintext: string | null): number | null {
  if (plaintext === null || !/^-?\d+$/.test(plaintext)) return null
  const amount = Number(plaintext)
  return Number.isSafeInteger(amount) ? amount : null
}
