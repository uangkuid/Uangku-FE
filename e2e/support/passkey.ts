import type { Page } from '@playwright/test'
import { UangkuCrypto } from '@uangku/core-crypto'
import { ACCOUNT, accountKeys, type FakeBackend } from './mockApi'

/**
 * Gives a Chromium page a passkey provider that says yes to everything, like a phone whose owner
 * always unlocks it. Without `prf` it is one that proves who the user is but cannot open their data.
 */
export async function addAuthenticator(page: Page, { prf = true } = {}) {
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('WebAuthn.enable')
  const { authenticatorId } = await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: prf,
    },
  })
  return {
    /** Whether the owner proves it is them; false makes every use of the passkey fail. */
    setVerified: (isUserVerified: boolean) =>
      devtools.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified }),
  }
}

/**
 * Adds a passkey to the account: a real one in the page's authenticator, and the account's keys
 * sealed for it at the fake backend. The page must be open on the app.
 */
export async function addPasskey(page: Page, backend: FakeBackend) {
  const crypto = new UangkuCrypto()
  const { id, output } = await page.evaluate(
    async ({ input, userId, name }) => {
      const prf = { eval: { first: new Uint8Array(input) } }
      const challenge = new Uint8Array(32)
      const made = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { id: 'localhost', name: 'Orata' },
          user: { id: new TextEncoder().encode(userId), name, displayName: name },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          extensions: { prf },
        },
      })) as PublicKeyCredential
      const used = (await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: 'localhost',
          userVerification: 'required',
          allowCredentials: [{ type: 'public-key', id: made.rawId }],
          extensions: { prf },
        },
      })) as PublicKeyCredential
      const first = used.getClientExtensionResults().prf?.results?.first as ArrayBuffer | undefined
      return { id: made.id, output: first ? [...new Uint8Array(first)] : null }
    },
    { input: [...crypto.passkeyPrfInput], userId: ACCOUNT.id, name: ACCOUNT.email },
  )
  const { session } = await accountKeys()
  // The app would not add a passkey without an output; this one was added on another device.
  const prfOutput = output ? Uint8Array.from(output) : new Uint8Array(32).fill(1)
  const sealed = await crypto.sealPasskeyUnlock(session, prfOutput)
  backend.passkeys.set(id, {
    name: 'Google Password Manager',
    addedAt: '2026-12-02T09:00:00+07:00',
    keys: {
      passkey_wrapped_private_key: sealed.wrappedPrivateKeyBase64,
      passkey_wrapped_sign_private_key: sealed.wrappedSignPrivateKeyBase64,
    },
  })
  return { id, output }
}
