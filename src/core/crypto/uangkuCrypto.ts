import { UangkuCrypto } from '@uangku/core-crypto'

let instance: UangkuCrypto | null = null

/** The app's one `UangkuCrypto`, created on first use. */
export function uangkuCrypto(): UangkuCrypto {
  instance ??= new UangkuCrypto()
  return instance
}
