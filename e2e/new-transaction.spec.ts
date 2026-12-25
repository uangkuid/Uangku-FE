import { signIn } from './support/mockApi'
import { test, expect, type Page } from './support/test'

const atHome = (url: URL) => url.pathname === '/'

async function openForm(page: Page) {
  await page.getByRole('button', { name: 'New transaction' }).click()
  return page.getByRole('dialog', { name: 'New transaction' })
}

test('adds a transaction in a sheet over the current page', async ({ page }) => {
  const backend = await signIn(page, '/')
  const sheet = await openForm(page)
  await expect(page).toHaveURL(atHome)
  await expect(sheet.getByRole('textbox', { name: 'Amount' })).toBeFocused()
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('45000')

  await sheet.getByRole('button', { name: 'More', exact: true }).click()
  const categories = page.getByRole('dialog', { name: 'Category' })
  await categories.getByRole('button', { name: 'Expand Food' }).click()
  await categories.getByRole('button', { name: 'Coffee' }).click()

  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(atHome)
  // Cash went from 1.250.000 to 1.205.000, next to Bank Jago's 500.000.
  await expect(page.getByTestId('total-balance')).toHaveText('Rp 1.705.000')
  // Home counts it at once, next to the 545.000 spent before.
  await expect(page.getByRole('region', { name: /so far$/ })).toContainText('Rp 590.000')
  // What left the device is sealed.
  const [sent] = backend.createdTransactions
  expect(JSON.parse(String(sent!.amount)).v).toBe(3)
  expect(JSON.stringify(sent)).not.toContain('45000')

  await page.getByRole('link', { name: 'Transactions' }).first().click()
  await expect(page.getByRole('button', { name: /Rp 45\.000/ })).toHaveCount(2)
})

test('saves several transactions in a row, and undoes the last', async ({ page }) => {
  const backend = await signIn(page, '/transactions')
  const sheet = await openForm(page)
  for (const amount of ['10000', '20000']) {
    await sheet.getByRole('textbox', { name: 'Amount' }).fill(amount)
    await sheet.getByRole('radio', { name: 'Bills' }).click()
    await sheet.getByRole('button', { name: 'More save options' }).click()
    await sheet.getByRole('menuitem', { name: 'Save & add another' }).click()
    await expect(sheet.getByRole('status')).toContainText('saved')
  }
  await expect(sheet.getByRole('status')).toContainText('Expense Rp 20.000 saved')
  expect(backend.createdTransactions).toHaveLength(2)

  await sheet.getByRole('button', { name: 'Undo' }).click()
  await expect(sheet.getByRole('status')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: /Rp 10\.000/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Rp 20\.000/ })).toHaveCount(0)
})

test('moves money between two wallets, then changes and deletes the transfer', async ({ page }) => {
  const backend = await signIn(page, '/')
  const sheet = await openForm(page)
  await sheet.getByRole('radio', { name: 'Transfer' }).click()
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('200000')
  await sheet.getByRole('textbox', { name: 'Notes' }).fill('Savings')
  await expect(
    sheet.getByRole('group', { name: 'From wallet' }).getByRole('button', { pressed: true }),
  ).toHaveText('Cash')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // The total is the same 1.750.000 as before, and so is what was spent.
  await expect(page.getByTestId('total-balance')).toHaveText('Rp 1.750.000')
  await expect(page.getByRole('region', { name: /so far$/ })).toContainText('Rp 545.000')
  const [sent] = backend.createdTransfers
  expect(JSON.stringify(sent)).not.toContain('200000')
  expect(JSON.stringify(sent)).not.toContain('Savings')

  // It is one row, and opens again from what the backend holds.
  await page.getByRole('link', { name: 'Transactions' }).first().click()
  const row = page.getByRole('button', { name: /Cash → Bank Jago/ })
  await expect(row).toHaveCount(1)
  await row.click()
  await page.getByRole('button', { name: 'Edit Transfer' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit transaction' })
  await expect(edit).toContainText('Transfer from Cash to Bank Jago')
  await edit.getByRole('textbox', { name: 'Amount' }).fill('300000')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(row).toContainText('Rp 300.000')

  await page.getByRole('link', { name: 'Wallet' }).first().click()
  await expect(page.getByRole('link', { name: /Bank Jago/ })).toContainText('Rp 800.000')
  await expect(page.getByRole('link', { name: /Cash/ })).toContainText('Rp 950.000')

  await page.getByRole('link', { name: 'Transactions' }).first().click()
  await row.click()
  // A sheet on its way out keeps its buttons for a moment, which WebKit on macOS can still see.
  const remove = page.getByRole('button', { name: 'Delete' })
  await expect(remove).toHaveCount(1)
  await remove.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(row).toHaveCount(0)
})

test('dismisses the sheets one at a time on a tap outside', async ({ page }) => {
  await signIn(page, '/')
  const sheet = await openForm(page)
  await sheet.getByRole('button', { name: 'More', exact: true }).click()
  const categories = page.getByRole('dialog', { name: 'Category' })
  await expect(categories).toBeVisible()

  // The top left corner is outside both sheets.
  await page.mouse.click(8, 8)
  await expect(categories).toBeHidden()
  await expect(sheet).toBeVisible()

  await page.mouse.click(8, 8)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('only closes the form on Back', async ({ page }) => {
  // Moving to another screen leaves a page of the app to go back to.
  await signIn(page, '/')
  await page.getByRole('link', { name: 'Transactions' }).first().click()
  const atTransactions = (url: URL) => url.pathname === '/transactions'
  await expect(page).toHaveURL(atTransactions)
  const sheet = await openForm(page)
  await expect(sheet).toBeVisible()

  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(atTransactions)

  await page.goBack()
  await expect(page).toHaveURL(atHome)
})
