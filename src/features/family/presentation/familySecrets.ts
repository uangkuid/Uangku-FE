/**
 * The Family Secret Key a family flow just made or received, in memory only, until the Family Kit
 * has been saved. It stays outside Pinia for the same reason as `registrationSecrets` and
 * `core/crypto/keyring`: devtools and state serialisation read stores. Never log it, store it or put
 * it in a URL.
 */
export const familySecrets = {
  /** The key to show on the Family Kit. Empty when there is none. */
  secretKey: '',
  /** The family's name, for the kit. */
  familyName: '',
  /** The key replaces an earlier one: the family is not new. */
  replaced: false,

  clear() {
    this.replaced = false
    this.secretKey = ''
    this.familyName = ''
  },
}
