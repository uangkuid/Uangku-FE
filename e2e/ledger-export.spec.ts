import { readFile } from 'node:fs/promises'
import { FAMILY, signIn } from './support/mockApi'
import { HOME_ID, mockFamily } from './support/mockFamily'
import { test, expect, type Page } from './support/test'

/** The files made of the accounting reports, on the device. */

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Export' })
const openSheet = (page: Page) => page.getByRole('button', { name: 'Export', exact: true }).click()

async function save(page: Page) {
  const started = page.waitForEvent('download')
  await sheet(page).getByRole('button', { name: 'Export', exact: true }).click()
  const download = await started
  const content = await readFile(await download.path())
  return { name: download.suggestedFilename(), content }
}

test('makes a PDF of a report, with the letters of the app', async ({ page }) => {
  await signIn(page, '/report/trial-balance')
  // Opened from the keyboard: Safari on macOS doesn't focus a button that is clicked, so there
  // focus would go to the page's heading instead.
  const opener = page.getByRole('button', { name: 'Export', exact: true })
  await opener.press('Enter')
  const { name, content } = await save(page)
  expect(name).toMatch(/^Orata-Trial-balance-\d{4}-\d{2}\.pdf$/)
  const text = content.toString('latin1')
  expect(text.startsWith('%PDF-')).toBe(true)
  expect(text).toContain('/FontFile2')

  await expect(page.getByRole('heading', { name: 'Your file is ready' })).toBeFocused()
  await expect(sheet(page)).toContainText(name)
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('makes a CSV of any part of the general ledger', async ({ page }) => {
  await signIn(page, '/report/ledger')
  await openSheet(page)
  await sheet(page).getByRole('radio', { name: /^CSV/ }).check()
  await sheet(page)
    .getByRole('radio', { name: /^Journal/ })
    .check()
  const journal = await save(page)
  expect(journal.name).toMatch(/^Orata-Journal-.*\.csv$/)
  expect(journal.content.toString()).toMatch(/Date.Entry.Account.Debit.Credit\r\n/)
  expect(journal.content.toString()).toMatch(/Warteg.Food.45000.0\r\n/)

  await sheet(page).getByRole('button', { name: 'Export another' }).click()
  await sheet(page)
    .getByRole('radio', { name: /^All accounts/ })
    .check()
  const all = await save(page)
  expect(all.name).toMatch(/^Orata-General-ledger-.*\.csv$/)
  expect(all.content.toString()).toMatch(/Bank Jago/)
})

test("has the family's book under its name, apart from the user's own", async ({ page }) => {
  await signIn(page, '/report/balance-sheet?book=family', {
    family: { id: FAMILY.id, role: 'Owner' },
    prepare: () =>
      mockFamily(
        page,
        [{ id: HOME_ID, name: 'Uang Rumah', amount: '1000000', balance: '4750000' }],
        [
          { category: 'Salary', amount: '5000000', note: 'Gaji' },
          { category: 'Food', amount: '1250000', note: 'Belanja' },
        ],
      ),
  })
  await expect(page.getByRole('region', { name: 'Assets' })).toContainText('Uang Rumah')
  await openSheet(page)
  await sheet(page).getByRole('radio', { name: /^CSV/ }).check()
  const { name, content } = await save(page)
  expect(name).toMatch(/^Orata-Family-Balance-sheet-.*\.csv$/)
  expect(content.toString()).toMatch(/Assets.Uang Rumah.4750000\r\n/)
  expect(content.toString()).not.toContain('Bank Jago')
})

test('has nothing to export for a family without a wallet', async ({ page }) => {
  await signIn(page, '/report/trial-balance?book=family', {
    family: { id: FAMILY.id, role: 'Owner' },
    prepare: () => mockFamily(page, []),
  })
  await expect(page.getByText('No family wallet yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0)
})

test('still makes a CSV without a connection', async ({ page, context }) => {
  await signIn(page, '/report/profit-and-loss')
  await expect(page.getByRole('region', { name: 'Profit and loss' })).toContainText('Food')
  // The fake backend would still answer.
  await page.unroute('**/api/**')
  await context.setOffline(true)
  await openSheet(page)
  const pdf = sheet(page).getByRole('radio', { name: /^PDF/ })
  await expect(pdf).toBeDisabled()
  await expect(sheet(page)).toContainText('Connect to the internet to make a PDF')
  expect((await save(page)).name).toMatch(/\.csv$/)
  await context.setOffline(false)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('exports from under the report', async ({ page }) => {
    await signIn(page, '/report/ledger')
    await openSheet(page)
    await expect(sheet(page).getByRole('radio', { name: /^All accounts/ })).toBeChecked()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false)
    expect((await save(page)).name).toMatch(/^Orata-General-ledger-.*\.pdf$/)
    await expect(sheet(page)).toContainText('Your file is ready')
  })
})
