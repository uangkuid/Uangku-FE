import { ACCOUNT, signIn } from './support/mockApi'
import { test, expect, type Page } from './support/test'

// The sheet shows days in the browser's time, and the fake devices signed in at +07:00.
test.use({ timezoneId: 'Asia/Jakarta' })

async function openDevices(page: Page) {
  await page.getByRole('button', { name: `Account, ${ACCOUNT.name}` }).click()
  await page
    .getByRole('dialog', { name: 'My Account' })
    .getByRole('button', { name: 'Devices' })
    .click()
  return page.getByRole('dialog', { name: 'Devices' })
}

test('lists the signed-in devices and signs one of them out', async ({ page }) => {
  const backend = await signIn(page, '/')
  const sheet = await openDevices(page)

  await expect(sheet.getByText('Active now · Signed in 2 Dec 2026')).toBeVisible()
  await expect(sheet.getByText('Last active 2 hours ago')).toBeVisible()
  await expect(sheet.getByText('Last active 14 Dec 2026')).toBeVisible()

  await sheet.getByRole('button', { name: 'Sign out Safari on iPhone' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Sign out Safari on iPhone?' })
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click()

  await expect(dialog).toHaveCount(0)
  await expect(sheet.getByText('Safari on iPhone', { exact: true })).toHaveCount(0)
  await expect(sheet.getByText('Firefox on macOS', { exact: true })).toBeVisible()
  expect(backend.devices.map(({ id }) => id)).toEqual(['here', 'laptop'])

  // Escape closes the top sheet only.
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'My Account' })).toBeVisible()
})

test('signs out all the other devices', async ({ page }) => {
  const backend = await signIn(page, '/')
  const sheet = await openDevices(page)

  await sheet.getByRole('button', { name: 'Sign out all other devices' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Sign out all other devices?' })
  await expect(dialog).toContainText('2 devices are signed out the next time they connect.')
  await dialog.getByRole('button', { name: 'Sign out all' }).click()

  await expect(sheet.getByText('No other devices are signed in.')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Sign out all other devices' })).toHaveCount(0)
  expect(backend.devices.map(({ id }) => id)).toEqual(['here'])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('shows the devices as a bottom sheet that fits the screen', async ({ page }) => {
    await signIn(page, '/')
    const sheet = await openDevices(page)

    await expect(sheet.getByRole('button', { name: 'Sign out all other devices' })).toBeInViewport()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false)
  })
})
