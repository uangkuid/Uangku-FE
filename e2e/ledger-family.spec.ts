import type { Page } from '@playwright/test'
import { FAMILY, signIn } from './support/mockApi'
import { HOME_ID, mockFamily } from './support/mockFamily'
import { test, expect } from './support/test'

/** The family's book in the ledger, opened with a real family key. */

const OWNER = { id: FAMILY.id, role: 'Owner' as const }
const HOME = { id: HOME_ID, name: 'Uang Rumah', amount: '1000000', balance: '4750000' }
const INCOME = { category: 'Salary', amount: '5000000', note: 'Gaji' }
const FOOD = { category: 'Food', amount: '1250000', note: 'Belanja' }

const REPORTS = ['ledger', 'trial-balance', 'profit-and-loss', 'balance-sheet']

type Args = Parameters<typeof mockFamily>
function signInWith(page: Page, path: string, wallets: Args[1], transactions?: Args[2]) {
  return signIn(page, path, {
    family: OWNER,
    prepare: () => mockFamily(page, wallets, transactions),
  })
}
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const book = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })

test('keeps the family’s book and period through every report', async ({ page }) => {
  await signInWith(page, '/report/trial-balance', [HOME], [INCOME, FOOD])
  const trial = region(page, 'Trial balance')
  await expect(trial).toContainText('Bank Jago')

  await book(page, 'Family').click()
  await page.getByRole('radio', { name: 'Yearly' }).click()
  await expect(trial).toContainText('Uang Rumah')
  await expect(trial).toContainText('Debits equal credits')
  await expect(trial).toContainText('Rp 7.250.000')
  // The books stay apart.
  await expect(trial).not.toContainText('Bank Jago')

  const panel = page.getByRole('navigation', { name: 'Report' })
  await panel.getByRole('link', { name: 'Balance sheet' }).click()
  await expect(page.getByText('Balanced', { exact: true })).toBeVisible()
  for (const side of ['Assets', 'Equity']) {
    await expect(region(page, side)).toContainText('Rp 4.750.000')
  }

  await panel.getByRole('link', { name: 'Profit and loss' }).click()
  const results = region(page, 'Profit and loss')
  await expect(results).toContainText('Rp 3.750.000')
  await expect(book(page, 'Family')).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Yearly' })).toBeChecked()

  await results.getByRole('link', { name: /^Food/ }).click()
  await expect(region(page, 'Food')).toContainText('Belanja')
  await expect(region(page, 'Food')).toContainText('Rp 1.250.000')
  await page.goBack()
  await expect(book(page, 'Family')).toBeChecked()

  await book(page, 'Personal').click()
  await expect(results).toContainText('Rp 45.000')
  await expect(results).not.toContainText('Rp 1.250.000')
})

test('leaves out what a member who isn’t verified wrote, and says so', async ({ page }) => {
  await signInWith(
    page,
    '/report/profit-and-loss?book=family',
    [HOME],
    [INCOME, { ...FOOD, by: 'Utami' }],
  )
  const why = "1 transaction was written by someone you haven't verified"
  await expect(page.getByText(why)).toBeVisible()
  await expect(region(page, 'Profit and loss')).not.toContainText('Food')

  await page
    .getByRole('navigation', { name: 'Report' })
    .getByRole('link', { name: 'Trial balance' })
    .click()
  const trial = region(page, 'Trial balance')
  await expect(trial).toContainText('Rp 1.250.000 difference')
  await expect(trial).toContainText(why)
  await expect(trial).not.toContainText('Debits equal credits')
})

test('has nothing to add up for a family wallet without transactions', async ({ page }) => {
  await signInWith(page, '/report/balance-sheet?book=family', [
    { ...HOME, amount: '0', balance: null },
  ])
  await expect(region(page, 'Assets')).toContainText('Uang Rumah')
  await expect(region(page, 'Assets')).toContainText('Rp 0')

  const panel = page.getByRole('navigation', { name: 'Report' })
  await panel.getByRole('link', { name: 'Trial balance' }).click()
  await expect(page.getByText('Nothing to add up yet')).toBeVisible()
  await panel.getByRole('link', { name: 'Profit and loss' }).click()
  await expect(page.getByText('No income or expenses this year')).toBeVisible()
})

test('says that the family has no wallet yet', async ({ page }) => {
  await signInWith(page, '/report/ledger?book=family', [])
  await expect(page.getByText('No family wallet yet')).toBeVisible()
  const panel = page.getByRole('navigation', { name: 'Report' })
  for (const name of ['Trial balance', 'Profit and loss', 'Balance sheet']) {
    await panel.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(page.getByText('No family wallet yet')).toBeVisible()
  }
})

test('asks for the key of a locked family, and stays on the personal book', async ({ page }) => {
  await signIn(page, '/report/trial-balance', { family: FAMILY })
  await expect(region(page, 'Trial balance')).toContainText('Bank Jago')
  await book(page, 'Family').click()
  await expect(page.getByRole('dialog')).toContainText('Family Key')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(book(page, 'Personal')).toBeChecked()
  await expect(region(page, 'Trial balance')).toContainText('Bank Jago')
})

test('has no book to choose without a family', async ({ page }) => {
  // An address kept from a family that was left shows the personal book.
  await signIn(page, '/report/ledger?book=family')
  const panel = page.getByRole('navigation', { name: 'Report' })
  await expect(page.getByRole('link', { name: /^Bank Jago/ })).toBeVisible()
  await expect(book(page, 'Family')).toHaveCount(0)
  for (const name of ['Trial balance', 'Profit and loss', 'Balance sheet']) {
    await panel.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(page.getByRole('link', { name: /^(Cash|Food)/ }).first()).toBeVisible()
    await expect(book(page, 'Family')).toHaveCount(0)
  }
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  for (const report of REPORTS) {
    test(`fits the family’s ${report}`, async ({ page }) => {
      // Amounts as long as a family may have.
      await signInWith(
        page,
        `/report/${report}?book=family`,
        [{ ...HOME, balance: '12344567890' }],
        [
          { ...INCOME, amount: '12345678900' },
          { ...FOOD, amount: '2111010' },
        ],
      )
      await expect(page.getByRole('link', { name: /^(Uang Rumah|Food)/ }).first()).toBeVisible()
      await expect(book(page, 'Family')).toBeChecked()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      ).toBe(false)
    })
  }
})
