import type { DeviceKeyStore } from './DeviceKeyStore'

/** Text encrypted with AES-256-GCM under a device key of its own, named `kid`. */
export interface DeviceSealed {
  kid: string
  enc: 'A256GCM'
  iv: string
  data: string
}

const encoder = new TextEncoder()

/**
 * Encrypts `text` under a new non-extractable key, which only opens it together with `boundTo`.
 * Rejects when the device cannot keep the key.
 */
export async function sealOnDevice(
  keys: DeviceKeyStore,
  text: string,
  boundTo: string,
): Promise<DeviceSealed> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  const kid = crypto.randomUUID()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(boundTo) },
    key,
    encoder.encode(text),
  )
  await keys.put(kid, key)
  return { kid, enc: 'A256GCM', iv: toBase64Url(iv), data: toBase64Url(new Uint8Array(data)) }
}

/** Rejects when the device key is gone (site data cleared in part) or the entry was changed. */
export async function openOnDevice(
  keys: DeviceKeyStore,
  sealed: DeviceSealed,
  boundTo: string,
): Promise<string> {
  const key = await keys.get(sealed.kid)
  if (!key) throw new Error('The device key is gone')
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: fromBase64Url(sealed.iv),
      additionalData: encoder.encode(boundTo),
    },
    key,
    fromBase64Url(sealed.data),
  )
  return new TextDecoder().decode(plain)
}

/** Never rejects: without IndexedDB there was no key to drop. */
export async function dropDeviceKey(keys: DeviceKeyStore, kid: string): Promise<void> {
  await keys.delete(kid).catch(() => undefined)
}

export function isDeviceSealed(value: Record<string, unknown>): boolean {
  return (
    value.enc === 'A256GCM' &&
    typeof value.kid === 'string' &&
    typeof value.iv === 'string' &&
    typeof value.data === 'string'
  )
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
