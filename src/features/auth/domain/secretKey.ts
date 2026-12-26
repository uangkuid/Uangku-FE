// Keys made before the product became Orata start with UANGKU- and are used exactly as they are.
const SECRET_KEY_PATTERN =
  /^(UANGKU|ORATA)-[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}$/

/**
 * The crypto library takes the Secret Key byte for byte, so `uangku-abc…` or a pasted key with
 * spaces would derive a different key. Trim it, drop inner whitespace and uppercase it first.
 */
export function normalizeSecretKey(value: string) {
  return value.replace(/\s+/g, '').toUpperCase()
}

/** Whether a normalized key has the `XXXXXX-XXXXXX-XXXXX-XXXXX-XXXXX` shape after `UANGKU-` or `ORATA-`. */
export function isSecretKey(value: string) {
  return SECRET_KEY_PATTERN.test(value)
}

/** Emails compare without case or surrounding spaces. */
export function normalizeEmail(value: string) {
  return value.trim().toLowerCase()
}
