/** Enough of an address for its owner to know it: `or•••@email.com`. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at < 1) return email
  const local = Array.from(email.slice(0, at))
  // Two of a very short one would be all of it.
  const shown = local.slice(0, local.length > 2 ? 2 : 1).join('')
  return `${shown}•••${email.slice(at)}`
}
