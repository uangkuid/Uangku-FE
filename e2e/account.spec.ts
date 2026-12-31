import { ACCOUNT, accountKeys, SIGN_UP_CODE, signIn } from './support/mockApi'
import { test, expect } from './support/test'

test('opens My Account over the screen and closes it with Escape', async ({ page }) => {
  await signIn(page, '/wallets')
  const opener = page.getByRole('button', { name: `Account, ${ACCOUNT.name}` })
  // Opened from the keyboard: Safari on macOS doesn't focus a button that is clicked, so there
  // would be no focus to return to.
  await opener.press('Enter')

  const sheet = page.getByRole('dialog', { name: 'My Account' })
  await expect(sheet).toBeVisible()
  await expect(page).toHaveURL((url) => url.pathname === '/wallets')
  await expect(sheet.getByText(ACCOUNT.name, { exact: true })).toBeVisible()
  await expect(sheet.getByText(ACCOUNT.email)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Logout' })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('signs out from My Account and asks for the login again', async ({ page }) => {
  const backend = await signIn(page, '/')
  const logout = page.waitForRequest((request) => request.url().endsWith('/api/auth/logout'))

  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page
    .getByRole('dialog', { name: 'My Account' })
    .getByRole('button', { name: 'Logout' })
    .click()

  expect((await logout).method()).toBe('POST')
  await expect(page).toHaveURL((url) => url.pathname === '/login')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(backend.hasSession).toBe(false)

  // The session is gone: a screen that needs one sends the browser back to the login.
  await page.goto('/wallets')
  await expect(page).toHaveURL((url) => url.pathname === '/login')
})

test('keeps the sheet open when signing out fails, and signs out on a second try', async ({
  page,
}) => {
  await signIn(page, '/')
  let attempts = 0
  await page.route('**/api/auth/logout', (route) =>
    ++attempts === 1
      ? route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ status: 500, message: 'Server error', data: null }),
        })
      : route.fallback(),
  )

  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  const sheet = page.getByRole('dialog', { name: 'My Account' })
  await sheet.getByRole('button', { name: 'Logout' }).click()

  await expect(sheet.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL((url) => url.pathname === '/')

  await sheet.getByRole('button', { name: 'Logout' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/login')
})

test('tells the other tabs of the app that it signed out', async ({ page }) => {
  await signIn(page, '/')
  // A listening tab, as the app's own tabs are (the fake backend serves only this page).
  const other = await page.context().newPage()
  await other.goto('/login')
  await other.evaluate(() => {
    const received: unknown[] = []
    ;(window as unknown as { received: unknown[] }).received = received
    new BroadcastChannel('uangku-auth').onmessage = (event) => received.push(event.data)
  })

  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page
    .getByRole('dialog', { name: 'My Account' })
    .getByRole('button', { name: 'Logout' })
    .click()

  await expect(page).toHaveURL((url) => url.pathname === '/login')
  await expect
    .poll(() => other.evaluate(() => (window as unknown as { received: unknown[] }).received))
    .toContainEqual({ type: 'logout' })
})

test('is a bottom sheet on a phone, and signs out from there too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, '/')

  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  const sheet = page.getByRole('dialog', { name: 'My Account' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId('sheet-handle')).toBeVisible()

  await sheet.getByRole('button', { name: 'Logout' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/login')
})

test('opens the Wallet and Family screens from My Account', async ({ page }) => {
  await signIn(page, '/')
  const account = page.getByRole('button', { name: `Account, ${ACCOUNT.name}` })
  const sheet = page.getByRole('dialog', { name: 'My Account' })

  await account.click()
  await sheet.getByRole('link', { name: 'Wallet' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/wallets')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Without a family, its screen is the one that starts one.
  await account.click()
  await sheet.getByRole('link', { name: 'Family' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/family/start')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('changes the account name from Personal Settings', async ({ page }) => {
  await signIn(page, '/')
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  const account = page.getByRole('dialog', { name: 'My Account' })
  await account.getByRole('button', { name: 'Personal Settings' }).click()

  const settings = page.getByRole('dialog', { name: 'Personal Settings' })
  await settings.getByRole('textbox', { name: 'Name' }).fill('Orata Baru')
  const request = page.waitForRequest((sent) => sent.method() === 'PUT')
  await settings.getByRole('button', { name: 'Save' }).click()

  expect((await request).postDataJSON()).toEqual({ name: 'Orata Baru' })
  await expect(settings).toHaveCount(0)
  await expect(account.getByText('Orata Baru', { exact: true })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Account, Orata Baru' })).toBeVisible()
})

test('keeps the income date picked in Date Settings', async ({ page }) => {
  await signIn(page, '/')
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  const account = page.getByRole('dialog', { name: 'My Account' })
  await account.getByRole('button', { name: 'Date Settings' }).click()

  const settings = page.getByRole('dialog', { name: 'Date Settings' })
  await settings.getByRole('radio', { name: '25', exact: true }).click()
  const request = page.waitForRequest((sent) => sent.method() === 'PUT')
  await settings.getByRole('button', { name: 'Save' }).click()

  // The server gets an envelope, never the day.
  expect((await request).postDataJSON().date).toContain('"v":3')
  await expect(settings).toHaveCount(0)

  await account.getByRole('button', { name: 'Date Settings' }).click()
  await expect(settings.getByRole('radio', { name: '25', exact: true })).toBeChecked()
})

test('turns the PIN on and off from the Require PIN switch', async ({ page }) => {
  const backend = await signIn(page, '/')
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  const toggle = page.getByRole('switch', { name: 'Require PIN' })
  await toggle.click()

  const sheet = page.getByRole('dialog', { name: 'Set PIN' })
  await sheet.getByRole('textbox', { name: 'New PIN' }).fill('246810')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await sheet.getByRole('textbox', { name: 'Confirm PIN' }).fill('246810')
  await sheet.getByRole('button', { name: 'Continue' }).click()

  const code = sheet.getByRole('textbox', { name: 'Verification code' })
  await code.fill('000000')
  await sheet.getByRole('button', { name: 'Turn on PIN' }).click()
  await expect(sheet.getByRole('alert')).toContainText("That code isn't right.")
  await code.fill(SIGN_UP_CODE)
  await sheet.getByRole('button', { name: 'Turn on PIN' }).click()

  await expect(sheet).toHaveCount(0)
  await expect(toggle).toBeChecked()
  expect(backend.createdPins.at(-1)).toEqual({
    pin: '246810',
    pin_confirmation: '246810',
    uuid: 'pin-code',
    otp: SIGN_UP_CODE,
  })

  await toggle.click()
  const off = page.getByRole('dialog', { name: 'Turn off PIN' })
  await off.getByRole('textbox', { name: 'Current PIN' }).fill('111111')
  await off.getByRole('button', { name: 'Continue' }).click()
  await off.getByRole('textbox', { name: 'Verification code' }).fill(SIGN_UP_CODE)
  await off.getByRole('button', { name: 'Turn off PIN' }).click()
  await expect(off.getByRole('alert')).toContainText("That PIN isn't right.")

  // The code still works, so only the PIN is typed again.
  await off.getByRole('textbox', { name: 'Current PIN' }).fill('246810')
  await off.getByRole('button', { name: 'Continue' }).click()
  await off.getByRole('button', { name: 'Turn off PIN' }).click()

  await expect(off).toHaveCount(0)
  await expect(toggle).not.toBeChecked()
})

test('adds a sub category from My Account, in full-height sheets on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, '/')
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page
    .getByRole('dialog', { name: 'My Account' })
    .getByRole('button', { name: 'Category' })
    .click()

  const list = page.getByRole('dialog', { name: 'Category', exact: true })
  await list.getByRole('button', { name: 'Food' }).click()
  const food = page.getByRole('dialog', { name: 'Food' })
  await expect(food.getByRole('button', { name: 'Coffee' })).toBeVisible()
  await food.getByRole('button', { name: 'Sub Category', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New Sub Category' })
  await form.getByRole('textbox', { name: 'Name' }).fill('Snack')
  // It slides: Tailwind makes the transition only from a class written whole.
  await expect(form).toHaveCSS('transition-property', /translate/)

  // Once it has slid up, only it and the edge of the one right under it show.
  await expect(list).toBeHidden()
  await expect
    .poll(async () => {
      const box = await form.boundingBox()
      return box && [Math.round(box.y), Math.round(box.y + box.height)]
    })
    .toEqual([64, 844])

  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  await expect(food.getByRole('button', { name: 'Snack' })).toBeVisible()
})

test('changes the password, and signs in again with the new one', async ({ page }) => {
  const backend = await signIn(page, '/')
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page
    .getByRole('dialog', { name: 'My Account' })
    .getByRole('button', { name: 'Change Password' })
    .click()

  const sheet = page.getByRole('dialog', { name: 'Change Password' })
  const current = sheet.getByPlaceholder('Enter your current password')
  await current.fill('not the password')
  await sheet.getByRole('button', { name: 'Continue' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Current password is incorrect.')

  await current.fill(ACCOUNT.password)
  await sheet.getByRole('button', { name: 'Continue' }).click()
  const password = 'Another-password-1'
  await sheet.getByPlaceholder('Create a strong password').fill(password)
  await sheet.getByPlaceholder('Enter it again').fill(password)
  await sheet.getByRole('button', { name: 'Continue' }).click()

  await sheet.getByRole('textbox', { name: 'Verification code' }).fill(SIGN_UP_CODE)
  await sheet.getByRole('button', { name: 'Change password' }).click()

  await expect(page).toHaveURL((url) => url.pathname === '/login')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Password changed. Sign in again.')).toBeVisible()
  expect(backend.passwordChanges).toHaveLength(1)

  // The real library opens the keys wrapped under the new password.
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
  await page.getByPlaceholder('Enter your password').fill(password)
  await page.getByRole('textbox', { name: 'Secret Key' }).fill((await accountKeys()).secretKey)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/')
})

test('changes the Secret Key, and signs in again with the new one', async ({ page }) => {
  const backend = await signIn(page, '/')
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page
    .getByRole('dialog', { name: 'My Account' })
    .getByRole('button', { name: 'Change Secret Key' })
    .click()

  const sheet = page.getByRole('dialog', { name: 'Change Secret Key' })
  await sheet.getByPlaceholder('Enter your current password').fill(ACCOUNT.password)
  await sheet.getByRole('button', { name: 'Continue' }).click()

  await sheet.getByRole('button', { name: 'Show new Secret Key' }).click()
  const key = sheet.getByRole('textbox', { name: 'Your new Secret Key' })
  await expect(key).toHaveValue(/^ORATA-[A-Z0-9-]+$/)
  const newKey = await key.evaluate((field: HTMLTextAreaElement) => field.value)
  expect(newKey).not.toBe((await accountKeys()).secretKey)
  const download = page.waitForEvent('download')
  await sheet.getByRole('button', { name: 'Download Emergency Kit' }).click()
  await download
  await sheet.getByRole('checkbox').check()
  await sheet.getByRole('button', { name: 'Continue' }).click()

  await sheet.getByRole('textbox', { name: 'Verification code' }).fill(SIGN_UP_CODE)
  await sheet.getByRole('button', { name: 'Change Secret Key' }).click()

  await expect(page).toHaveURL((url) => url.pathname === '/login')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Secret Key changed. Sign in again.')).toBeVisible()
  expect(backend.passwordChanges).toHaveLength(1)

  // The real library opens the keys wrapped under the new key.
  await page.getByPlaceholder('Enter your password').fill(ACCOUNT.password)
  await page.getByRole('textbox', { name: 'Secret Key' }).fill(newKey)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/')
})
