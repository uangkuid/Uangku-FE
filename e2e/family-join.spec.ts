import { signIn } from './support/mockApi'
import { test, expect } from './support/test'

test('joins a family with the invite code and lands on its locked Family screen', async ({
  page,
}) => {
  const backend = await signIn(page, '/family/join')

  const code = page.getByRole('textbox', { name: 'Invite code' })
  const join = page.getByRole('button', { name: 'Join family' })
  await expect(join).toBeDisabled()

  // Letters and digits only, in capitals, grouped as the admin reads them out.
  await code.fill('k7qp-2mxd99')
  await expect(code).toHaveValue('K7QP-2MXD')
  await join.click()

  // The server got the code as the admin's screen shows it, nothing else of the user's.
  await expect.poll(() => backend.joins.length).toBe(1)
  expect(backend.joins[0]).toEqual({ code: 'K7QP2MXD' })

  // The invitation carried no Secret Key, so the key is not here yet and the family waits for it.
  await expect(page).toHaveURL((url) => url.pathname === '/family')
  await expect(page.getByText('Your family is locked')).toBeVisible()
})
