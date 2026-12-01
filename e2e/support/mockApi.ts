import { expect, type Page } from '@playwright/test'
import { UangkuCrypto } from '@uangku/core-crypto'

/**
 * A fake Uangku backend for the e2e tests, served with `page.route`, so CI needs no server or
 * database. The account's keys are made with the real crypto library (at a low iteration count to
 * stay fast), so the browser runs the real login derivation and unwraps a real private key.
 */
export const ACCOUNT = {
  id: 'user-orata',
  name: 'Orata',
  email: 'orata@email.com',
  password: 'example-password',
}

const ITERATIONS = 1000

interface Keys {
  secretKey: string
  salt: string
  authKey: string
  publicKey: string
  wrappedPrivateKey: string
}

let keys: Promise<Keys> | null = null

/** The account's keys, made once per worker. */
export function accountKeys(): Promise<Keys> {
  keys ??= (async () => {
    const registration = await new UangkuCrypto().prepareRegistration(
      ACCOUNT.password,
      null,
      ITERATIONS,
    )
    registration.session.destroy()
    return {
      secretKey: registration.secretKey,
      salt: registration.saltBase64,
      authKey: registration.authKey,
      publicKey: registration.publicKeyBase64,
      wrappedPrivateKey: registration.wrappedPrivateKeyBase64,
    }
  })()
  return keys
}

/** The code the fake backend "emails" during sign-up. */
export const SIGN_UP_CODE = '123456'

export interface FakeBackend {
  /** Whether the browser holds a refresh cookie: a session that survives a reload. */
  hasSession: boolean
  logins: number
  /** The bodies of the sign-up requests that created an account. */
  registrations: Record<string, unknown>[]
}

/** Routes `/api/**` of this page to the fake backend. */
export async function mockBackend(page: Page): Promise<FakeBackend> {
  const { authKey, salt, publicKey, wrappedPrivateKey } = await accountKeys()
  const backend: FakeBackend = { hasSession: false, logins: 0, registrations: [] }

  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace(/^\/api/, '')
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>
    const reply = (status: number, data: unknown, message = 'Success') =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ status, message, data }),
      })

    switch (`${request.method()} ${path}`) {
      case 'POST /auth/pre-register':
        return body.email === ACCOUNT.email
          ? reply(400, null, 'Email already taken!')
          : reply(200, { email: body.email })
      case 'POST /otp/send/register':
        return body.email === ACCOUNT.email
          ? reply(400, null, 'Pre-register expired please try again!')
          : reply(200, { email: body.email, uuid: 'sign-up-uuid' })
      case 'POST /auth/register':
        if (body.otp !== SIGN_UP_CODE) return reply(409, null, 'Invalid OTP!')
        backend.registrations.push(body)
        backend.hasSession = true
        return reply(201, { id: 'user-new', token: 'access-token' })
      case 'POST /auth/salt':
        return reply(200, { salt, iterations: ITERATIONS })
      case 'POST /auth/login':
        if (body.email !== ACCOUNT.email || body.auth_key !== authKey) {
          return reply(400, null, 'Wrong email or credentials!')
        }
        backend.hasSession = true
        backend.logins += 1
        return reply(200, {
          id: ACCOUNT.id,
          name: ACCOUNT.name,
          avatar: null,
          token: 'access-token',
          public_key: publicKey,
          wrapped_private_key: wrappedPrivateKey,
        })
      case 'POST /auth/refresh-token':
        return backend.hasSession
          ? reply(200, { token: 'access-token' })
          : reply(401, null, 'Invalid refresh token')
      case 'POST /auth/logout':
        backend.hasSession = false
        return reply(200, null)
      case 'GET /user':
        return reply(200, {
          id: ACCOUNT.id,
          name: ACCOUNT.name,
          email: ACCOUNT.email,
          avatar: null,
          config: { is_pin_enabled: 0, start_date_month: null },
          family: null,
        })
      default:
        return reply(404, null, 'Data not found')
    }
  })
  return backend
}

/** Fills the login form's second step and signs in. */
export async function unlock(page: Page, { secretKey = true, remember = false } = {}) {
  await page.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  if (secretKey) {
    await page.getByRole('textbox', { name: 'Secret Key' }).fill((await accountKeys()).secretKey)
    if (remember) await page.getByRole('checkbox', { name: /Remember Secret Key/ }).check()
  }
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Opens `path`, which sends the signed-out browser to login, and signs in to come back to it. */
export async function signIn(page: Page, path = '/'): Promise<FakeBackend> {
  const backend = await mockBackend(page)
  await page.goto(path)
  await page.getByRole('textbox', { name: 'Email' }).fill(ACCOUNT.email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await unlock(page)
  await expect(page).toHaveURL((url) => url.pathname === new URL(path, url).pathname)
  return backend
}
