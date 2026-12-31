import { readFile } from 'node:fs/promises'
import { ACCOUNT, mockBackend, NEW_ACCOUNT_ID, SIGN_UP_CODE } from './support/mockApi'
import { test, expect, type Page } from './support/test'

const NEW_USER = { name: 'Budi', email: 'budi@uangku.id', password: 'a-long-Password-1' }

// A real RSA-4096 key pair and 600 000 PBKDF2 rounds take a while, longer on slow runners.
test.describe.configure({ timeout: 90_000 })

async function fillDetails(page: Page, email = NEW_USER.email) {
  await page.getByRole('textbox', { name: 'Name' }).fill(NEW_USER.name)
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByPlaceholder('Enter your password', { exact: true }).fill(NEW_USER.password)
  await page.getByPlaceholder('Enter your password confirmation').fill(NEW_USER.password)
  await page.getByRole('button', { name: 'Create account' }).click()
}

async function generateKey(page: Page) {
  await page.getByRole('button', { name: 'Generate Secret Key' }).click()
  await page.getByRole('link', { name: 'Verify your email' }).click({ timeout: 60_000 })
}

test('creates an account, saves the Emergency Kit and opens home unlocked', async ({
  browserName,
  page,
}) => {
  const backend = await mockBackend(page)
  await page.goto('/register')
  await fillDetails(page)
  await generateKey(page)

  const code = page.getByRole('textbox', { name: /Verification code/ })
  await code.fill('000000')
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('alert')).toContainText("That code isn't right")

  await code.fill(SIGN_UP_CODE)
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: 'Your Emergency Kit' })).toBeVisible()

  // The server got derived keys and encrypted values, never the password or the Secret Key.
  await page.getByRole('button', { name: 'Show Secret Key' }).click()
  const secretKey = await page.getByRole('textbox', { name: 'Your Secret Key' }).inputValue()
  expect(secretKey).toMatch(/^ORATA-[A-Z0-9]{6}-[A-Z0-9]{6}(-[A-Z0-9]{5}){3}$/)
  const [sent] = backend.registrations
  expect(sent).toMatchObject({ name: NEW_USER.name, email: NEW_USER.email, iterations: 600000 })
  expect(sent!.sign_public_key).toEqual(expect.any(String))
  expect(sent!.wrapped_sign_private_key).toEqual(expect.any(String))
  // Envelope v3: the first wallet is made once the account exists, signed with its id.
  expect(sent).not.toHaveProperty('wallet_name')
  await expect.poll(() => backend.createdWallets.length).toBe(1)
  const [cash] = backend.createdWallets
  expect(JSON.parse(String(cash!.name))).toMatchObject({ v: 3, kid: NEW_ACCOUNT_ID })
  for (const body of [sent, cash]) {
    expect(JSON.stringify(body)).not.toContain(NEW_USER.password)
    expect(JSON.stringify(body)).not.toContain(secretKey)
  }

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save Secret Key' }).click()
  const kit = await download
  expect(kit.suggestedFilename()).toBe('Orata-Emergency-Kit.pdf')
  const pdf = await readFile(await kit.path(), 'latin1')
  expect(pdf.startsWith('%PDF-')).toBe(true)
  expect(pdf).toContain(secretKey)

  await expect(page.getByRole('checkbox', { name: /Remember Secret Key/ })).toBeChecked()
  await page.getByRole('link', { name: 'Continue to Orata' }).click()
  // A passkey is offered first, but not in every build of a browser: WebKit on Linux has none.
  const notNow = page.getByRole('link', { name: 'Not now' })
  await expect(notNow.or(page.getByLabel(`Account, ${NEW_USER.name}`))).toBeVisible()
  // eslint-disable-next-line playwright/no-conditional-in-test
  if (browserName === 'chromium' || (await notNow.isVisible())) await notNow.click()

  await expect(page).toHaveURL((url) => url.pathname === '/')
  await expect(page.getByLabel(`Account, ${NEW_USER.name}`)).toBeVisible()
  const stored = await page.evaluate(() => JSON.stringify(localStorage))
  expect(stored).toContain('A256GCM')
  expect(stored).not.toContain(secretKey)
})

test('points an email with an account to sign in', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/register')

  await fillDetails(page, ACCOUNT.email)

  await expect(page.getByRole('alert')).toHaveText(
    'This email already has an account. Sign in instead.',
  )
  await expect(page).toHaveURL((url) => url.pathname === '/register')
})

test('starts over after a reload in the middle of signing up', async ({ page }) => {
  await mockBackend(page)
  await page.goto('/register')
  await fillDetails(page)
  await expect(page).toHaveURL((url) => url.pathname === '/register/secret-key')

  await page.reload()

  await expect(page).toHaveURL((url) => url.pathname === '/register')
})
