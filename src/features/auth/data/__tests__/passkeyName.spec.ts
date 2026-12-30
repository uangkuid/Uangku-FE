import { describe, expect, it } from 'vitest'
import type { NewPasskey } from '@/core/platform/webauthn'
import { passkeyNameFor } from '../passkeyName'

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0'
const made = (aaguid: string | null, attachment?: string, transports: string[] = []) =>
  ({
    aaguid,
    credential: { authenticatorAttachment: attachment, response: { transports } },
  }) as unknown as NewPasskey

describe('passkeyNameFor', () => {
  it.each([
    [made('08987058-cadc-4b81-b6e1-30de50dcbe96', 'platform'), 'Windows Hello'],
    [made('00000000-0000-0000-0000-000000000000', 'platform', ['internal']), 'Passkey on Windows'],
    [made(null, 'cross-platform', ['usb', 'nfc']), 'Security key'],
    [made(null, 'cross-platform', ['hybrid', 'internal']), 'Passkey'],
    [made(null), 'Passkey'],
  ])('names %o', (passkey, name) => {
    expect(passkeyNameFor(passkey, WINDOWS)).toBe(name)
  })
})
