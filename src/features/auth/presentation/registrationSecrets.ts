/**
 * The password and Secret Key of the account being created, in memory only. They stay outside Pinia
 * for the same reason as `core/crypto/keyring`: devtools and state serialisation read stores.
 */
export const registrationSecrets = {
  /** Typed on the first step, kept only until the keys are made from it. */
  password: '',
  /** Made on this device, shown once on the Emergency Kit. */
  secretKey: '',

  clear() {
    this.password = ''
    this.secretKey = ''
  },
}
