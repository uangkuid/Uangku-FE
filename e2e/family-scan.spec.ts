import { UangkuCrypto } from '@uangku/core-crypto'
import qrcode from 'qrcode-generator'
import type { Page } from '@playwright/test'
import { ACCOUNT, accountKeys, signIn } from './support/mockApi'
import { test, expect } from './support/test'

const FAMILY_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

/** A real invitation without a Secret Key, as an admin's screen would show it now. */
async function invitation() {
  const library = new UangkuCrypto()
  const { session } = await accountKeys()
  const family = await library.createFamilyKey(session, ACCOUNT.id, FAMILY_ID)
  const invite = await library.createFamilyInvite('Keluarga Orata', 'Ayah', null, family.familyKey)
  const frame = await library.familyInviteQrFrame(invite, Math.floor(Date.now() / 1000))
  return { id: invite.id, sealedPreview: invite.sealedPreview, frame }
}

/** Stands in for the camera: a canvas that shows the QR of `text`. */
async function camera(page: Page, text: string) {
  const qr = qrcode(0, 'L')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const dark = Array.from({ length: count }, (_, row) =>
    Array.from({ length: count }, (_, column) => qr.isDark(row, column)),
  )
  await page.evaluate((modules) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const scale = 5
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = (modules.length + 8) * scale
      const context = canvas.getContext('2d')!
      const draw = () => {
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.fillStyle = '#000'
        modules.forEach((row, y) =>
          row.forEach((on, x) => {
            if (on) context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale)
          }),
        )
        requestAnimationFrame(draw)
      }
      draw()
      return canvas.captureStream(10)
    }
  }, dark)
}

// eslint-disable-next-line playwright/no-skipped-test
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'canvas capture as a camera is only dependable in Chromium',
)

test('scans an invitation, shows who invites, and joins', async ({ page }) => {
  const backend = await signIn(page, '/family/join')
  const invite = await invitation()
  await page.route(`**/api/family/invite/${invite.id}/preview`, (route) =>
    route.fulfill({
      json: {
        status: 200,
        message: 'OK',
        data: {
          id: invite.id,
          family: FAMILY_ID,
          sealed_preview: invite.sealedPreview,
          member_count: 1,
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        },
      },
    }),
  )
  await camera(page, invite.frame)

  await page.getByRole('button', { name: 'Allow camera' }).click()

  await expect(page).toHaveURL((url) => url.pathname === '/family/join/invitation')
  await expect(page.getByRole('heading', { name: 'Keluarga Orata has invited you' })).toBeVisible()
  expect(backend.joins).toHaveLength(0)

  await page.getByRole('button', { name: 'Join family' }).click()

  await expect.poll(() => backend.joins.length).toBe(1)
  expect(backend.joins[0]).toMatchObject({ invitation_id: invite.id })
  await expect(page).toHaveURL((url) => url.pathname === '/family')
})

test('says so when the code is not an invitation', async ({ page }) => {
  await signIn(page, '/family/join')
  await camera(page, 'https://example.com/menu')

  await page.getByRole('button', { name: 'Allow camera' }).click()

  await expect(page.getByRole('alert')).toContainText('That isn’t an Orata family invitation.')
})
