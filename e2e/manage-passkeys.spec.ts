import type { Page } from '@playwright/test'
import { ACCOUNT, accountKeys, SIGN_UP_CODE, signIn } from './support/mockApi'
import { addAuthenticator, addPasskey } from './support/passkey'
import { expect, test } from './support/test'

// Making the account's keys at 600 000 rounds takes a while on a slow machine.
test.slow()

const sheetOf = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const codeField = (page: Page) => page.getByRole('textbox', { name: /code/i })

async function openAccountRow(page: Page, row: string) {
  await page
    .getByRole('button', { name: /account/i })
    .first()
    .click()
  await sheetOf(page, 'My Account').getByRole('button', { name: row }).click()
}

async function startAdding(page: Page) {
  await openAccountRow(page, 'Passkeys')
  await sheetOf(page, 'Passkeys').getByRole('button', { name: 'Add passkey' }).click()
  const sheet = sheetOf(page, 'Add passkey')
  await sheet.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await codeField(page).fill(SIGN_UP_CODE)
  await sheet.getByRole('button', { name: 'Continue' }).click()
  return sheet
}

test('says when the browser cannot make a passkey', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'PublicKeyCredential'))
  await signIn(page)
  await openAccountRow(page, 'Passkeys')

  const sheet = sheetOf(page, 'Passkeys')
  await expect(sheet.getByText("This browser can't create passkeys.")).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Add passkey' })).toBeDisabled()
})

test.describe('with an authenticator', () => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium has a virtual one.')

  test('adds a passkey that then signs in and opens the data', async ({ page }) => {
    const outputs: number[][] = []
    await page.exposeFunction('keepOutput', (output: number[]) => outputs.push(output))
    await page.addInitScript(() => {
      const { credentials } = navigator
      const keep = (credential: Credential | null) => {
        const { prf } = (credential as PublicKeyCredential).getClientExtensionResults()
        const first = prf?.results?.first as ArrayBuffer | undefined
        const { keepOutput } = window as unknown as { keepOutput: (output: number[]) => void }
        if (first) keepOutput([...new Uint8Array(first)])
        return credential
      }
      const create = credentials.create.bind(credentials)
      const get = credentials.get.bind(credentials)
      credentials.create = async (options) => keep(await create(options))
      credentials.get = async (options) => keep(await get(options))
    })
    const backend = await signIn(page)
    await addAuthenticator(page)
    const bodies: string[] = []
    page.on('request', (request) => bodies.push(request.postData() ?? ''))

    const sheet = await startAdding(page)
    // Some give what opens the data as they are made, others only once they are used.
    const usePasskey = sheet.getByRole('button', { name: 'Use passkey' })
    const name = sheet.getByRole('textbox', { name: 'Name' })
    await expect(usePasskey.or(name)).toBeVisible()
    // eslint-disable-next-line playwright/no-conditional-in-test
    if (await usePasskey.isVisible()) await usePasskey.click()
    await name.fill('My laptop')
    await sheet.getByRole('button', { name: 'Done' }).click()

    await expect(sheetOf(page, 'Passkeys').getByText('My laptop')).toBeVisible()
    expect([...backend.passkeys.values()].map((passkey) => passkey.name)).toEqual(['My laptop'])
    // What the passkey gave stays in the browser.
    expect(outputs.length).toBeGreaterThan(0)
    expect(bodies.join()).toContain('"clientExtensionResults":{}')
    for (const output of outputs) {
      expect(bodies.join()).not.toContain(Buffer.from(output).toString('base64').replace(/=+$/, ''))
      expect(bodies.join()).not.toContain(Buffer.from(output).toString('base64url'))
    }

    backend.hasSession = false
    await page.goto('/wallets')
    await page.getByRole('button', { name: 'Sign in with passkey' }).click()
    await expect(page.getByRole('link', { name: /^Bank Jago Rp/ })).toBeVisible()
  })

  test('does not add a passkey that cannot open the data', async ({ page }) => {
    const backend = await signIn(page)
    await addAuthenticator(page, { prf: false })

    const sheet = await startAdding(page)

    await expect(sheet.getByRole('alert')).toHaveText(
      "This passkey can't open your data, so we didn't add it.",
    )
    await expect(sheet.getByRole('button', { name: 'Try again' })).toBeVisible()
    expect(backend.passkeys.size).toBe(0)
  })

  test('says that the device has one already', async ({ page }) => {
    const backend = await signIn(page)
    await addAuthenticator(page)
    await addPasskey(page, backend)

    const sheet = await startAdding(page)

    await expect(sheet.getByRole('alert')).toContainText('already has a passkey')
    await sheet.getByRole('button', { name: 'Close' }).last().click()
    await expect(sheetOf(page, 'Passkeys').getByText('Google Password Manager')).toBeVisible()
  })

  test('removes the only passkey with an emailed code', async ({ page }) => {
    const backend = await signIn(page)
    await addAuthenticator(page)
    await addPasskey(page, backend)
    await openAccountRow(page, 'Passkeys')

    await page.getByRole('button', { name: 'Edit Google Password Manager' }).click()
    await sheetOf(page, 'Edit passkey').getByRole('button', { name: 'Remove passkey' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Remove your only passkey?' })
    await dialog.getByRole('button', { name: 'Continue' }).click()
    const sheet = sheetOf(page, 'Remove passkey')
    await codeField(page).fill('000000')
    await sheet.getByRole('button', { name: 'Remove passkey' }).click()
    await expect(sheet.getByText("That code isn't right.")).toBeVisible()
    await codeField(page).fill(SIGN_UP_CODE)
    await sheet.getByRole('button', { name: 'Remove passkey' }).click()

    await expect(page.getByText('Passkey removed.')).toBeVisible()
    await expect(sheetOf(page, 'Passkeys').getByText('No passkeys yet')).toBeVisible()
    expect(backend.passkeys.size).toBe(0)
  })

  test('asks for the Secret Key to change the password after a passkey', async ({ page }) => {
    const backend = await signIn(page)
    await addAuthenticator(page)
    await addPasskey(page, backend)
    backend.hasSession = false
    await page.goto('/')
    await page.getByRole('button', { name: 'Sign in with passkey' }).click()
    await openAccountRow(page, 'Change Password')

    const sheet = sheetOf(page, 'Change Password')
    await sheet.getByPlaceholder('Enter your current password').fill(ACCOUNT.password)
    await sheet
      .getByRole('textbox', { name: 'Secret Key' })
      .fill((await accountKeys()).secretKey.toLowerCase())
    await sheet.getByRole('button', { name: 'Continue' }).click()

    await expect(sheet.getByText('Step 2 of 3')).toBeVisible()
  })
})
