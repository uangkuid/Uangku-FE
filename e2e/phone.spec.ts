import { FAMILY, signIn } from './support/mockApi'
import { test, expect, type Page } from './support/test'

test.use({ viewport: { width: 390, height: 844 } })

const scrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)

test('moves between the screens with the bottom navigation', async ({ page }) => {
  await signIn(page, '/', { family: FAMILY })
  const navigation = page.getByRole('navigation', { name: 'Main' })
  await expect(page.getByRole('button', { name: 'Expand navigation' })).toHaveCount(0)

  for (const [name, path] of [
    ['Transactions', '/transactions'],
    ['Wallet', '/wallets'],
    ['Report', '/report'],
    ['Family', '/family'],
    ['Home', '/'],
  ] as const) {
    await navigation.getByRole('link', { name, exact: true }).click()
    await expect(page).toHaveURL((url) => url.pathname === path)
    await expect(navigation.getByRole('link', { name, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(await scrollsSideways(page)).toBe(false)
  }
})

test('opens the form as a bottom sheet that a drag closes', async ({ page }) => {
  await signIn(page, '/')
  await page.getByRole('button', { name: 'New transaction' }).click()
  const sheet = page.getByRole('dialog', { name: 'New transaction' })

  // Once it has slid up, it spans the window and rests on its bottom edge.
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox()
      return box && [Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height)]
    })
    .toEqual([0, 390, 844])

  const handle = sheet.getByTestId('sheet-handle')
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + 300, { steps: 5 })
  await page.mouse.up()

  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('picks the year inside the transaction calendar', async ({ page }) => {
  await signIn(page, '/transactions')
  const calendar = page.getByRole('region', { name: 'Calendar' })

  const year = new Date().getFullYear()
  await calendar.getByRole('button', { name: `Year, ${year}` }).click()
  await calendar.getByRole('option', { name: String(year - 1) }).click()

  await expect(page.getByText(new RegExp(`${year - 1} · 0 transactions`))).toBeVisible()
})
