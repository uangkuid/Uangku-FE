import { EnvelopeContextInput, UangkuCrypto } from '@uangku/core-crypto'
import type { Page, TestInfo } from '@playwright/test'
import { ACCOUNT, signIn, type FakeBackend } from './support/mockApi'
import { test, expect } from './support/test'

/**
 * A family's whole life against a fake backend that stores envelopes: the browser makes the real
 * keys, shares a wallet, removes a member, rotates the key and leaves.
 */
test.describe.configure({ timeout: 180_000 })

const UTAMI = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

type Body = Record<string, unknown>

interface Member {
  id: string
  role: 'Owner' | 'Admin' | 'Member'
  name: string | null
  revision: number
  granted: boolean
}

async function fakeFamily(page: Page, backend: FakeBackend) {
  const library = new UangkuCrypto()
  const utami = await library.prepareRegistration('another password', null, 600_000)

  const family = { id: '', name: '', revision: 1, publicKey: '', keyVersion: 1, wrap: '' }
  const secret = { wrapped: '', kek: '', generation: 1 }
  let rotationRequired: string | null = null
  let members: Member[] = []
  const wallets: (Body & { id: string; access: string[] })[] = []
  const staged = new Map<string, Body>()

  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')
    const method = request.method()
    const body = (request.postDataJSON() ?? {}) as Body
    const reply = (data: unknown, meta?: object) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 200, message: 'Success', data, meta }),
      })
    const list = (items: unknown[]) =>
      reply(items, { current_page: 1, total_data: items.length, total_page: 1 })

    if (path === `/user/${UTAMI}/keys`) {
      return reply({
        id: UTAMI,
        public_key: utami.publicKeyBase64,
        sign_public_key: utami.signPublicKeyBase64,
      })
    }

    if (method === 'POST' && path === '/family') {
      Object.assign(family, {
        id: body.id,
        name: body.name,
        publicKey: body.public_key,
        wrap: body.wrapped_private_key,
      })
      Object.assign(secret, { wrapped: body.secret_wrapped_private_key, kek: body.secret_kek })
      // Utami joined meanwhile, holds the key and sealed their name to it.
      const name = await library.sealEnvelope(
        utami.session,
        UTAMI,
        family.publicKey,
        new EnvelopeContextInput('family_members', UTAMI, 'display_name', family.id, 1),
        'Utami',
      )
      members = [
        { id: ACCOUNT.id, role: 'Owner', name: null, revision: 0, granted: true },
        { id: UTAMI, role: 'Member', name, revision: 1, granted: true },
      ]
      return reply({ id: family.id })
    }

    const wallet = /^\/wallet\/([^/]+)(\/member(\/([^/]+)\/revoke)?|\/snapshot)?$/.exec(path)
    const shared = wallet && wallets.find((item) => item.id === wallet[1])
    if (method === 'POST' && path === '/wallet' && body.family_id) {
      const made = { ...body, id: String(body.id), revision: 1, access: [ACCOUNT.id] }
      wallets.push(made)
      return reply(made)
    }
    if (method === 'GET' && path === '/wallet' && url.searchParams.get('family_id')) {
      return list(
        wallets.map(({ access, ...item }) => ({
          ...item,
          type: 'family',
          status: 'active',
          key_version: family.keyVersion,
          role: access[0] === ACCOUNT.id ? 'Admin' : 'Member',
          created_at: '2026-12-20T10:00:00+07:00',
        })),
      )
    }
    if (shared) {
      const [, , action, revoke, userId] = wallet!
      if (action === '/snapshot') return reply(null)
      if (revoke) {
        shared.access = shared.access.filter((id) => id !== userId)
        return reply(null)
      }
      if (method === 'POST') {
        shared.access.push(String(body.user_id))
        return reply(null)
      }
      return list(
        shared.access.map((id) => ({
          id,
          avatar: null,
          role: id === ACCOUNT.id ? 'Admin' : 'Member',
        })),
      )
    }

    if (!family.id || !path.startsWith(`/family/${family.id}`)) return route.fallback()
    const action = `${method} ${path.slice(`/family/${family.id}`.length)}`
    const key = { public_key: family.publicKey, key_version: family.keyVersion }
    const keyState = { has_secret_key: true, secret_generation: secret.generation }
    switch (action) {
      case 'GET ':
        return reply({
          id: family.id,
          name: family.name,
          revision: family.revision,
          ...key,
          ...keyState,
          member_count: members.length,
          rotation_required_at: rotationRequired,
        })
      case 'PUT ':
        Object.assign(family, { name: body.name, revision: body.revision })
        return reply({ revision: body.revision })
      case 'GET /my-key':
        return reply({
          ...key,
          ...keyState,
          wrapped_private_key: family.wrap,
          key_status: 'granted',
          rotation_required_at: rotationRequired,
        })
      case 'GET /secret-wrap':
        return reply({
          ...key,
          secret_generation: secret.generation,
          secret_wrapped_private_key: secret.wrapped,
          secret_kek: secret.kek,
        })
      case 'GET /member':
      case 'GET /admin':
        return list(
          members
            .filter((member) => action === 'GET /member' || member.role !== 'Member')
            .map((member) => ({
              id: member.id,
              avatar: null,
              role: member.role,
              key_status: member.granted ? 'granted' : 'pending',
              display_name: member.name,
              display_name_revision: member.revision,
              created_at: '2026-12-20T10:00:00+07:00',
            })),
        )
      case 'PUT /profile':
        Object.assign(members[0]!, { name: body.display_name, revision: body.revision })
        return reply({ revision: body.revision })
      case `POST /member/${UTAMI}/revoke`:
        members = members.filter((member) => member.id !== UTAMI)
        wallets.forEach((item) => (item.access = item.access.filter((id) => id !== UTAMI)))
        rotationRequired = '2026-12-23T10:00:00+07:00'
        return reply(null)
      case 'POST /rotation':
        staged.clear()
        return reply({
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          key_version: body.key_version,
          expires_at: '2026-12-23T11:00:00+07:00',
        })
      case 'GET /rotation/records': {
        const record = (
          table: string,
          id: string,
          field: string,
          scope: string,
          revision: unknown,
          envelope: unknown,
        ) => ({ table, record_id: id, field, scope, revision, envelope })
        const data = [
          record('families', family.id, 'name', family.id, family.revision, family.name),
          ...wallets.flatMap((item) =>
            ['name', 'amount'].map((field) =>
              record('wallets', item.id, field, item.id, item.revision, item[field]),
            ),
          ),
          ...members
            .filter((member) => member.name)
            .map((member) =>
              record(
                'family_members',
                member.id,
                'display_name',
                family.id,
                member.revision,
                member.name,
              ),
            ),
        ]
        return reply({ data, meta: { current_page: 1, last_page: 1, total: data.length } })
      }
      case 'POST /rotation/records':
        for (const item of body.records as Body[]) {
          staged.set(`${item.table}|${item.record_id}|${item.field}`, item)
        }
        return reply({ staged: (body.records as Body[]).length })
      case 'POST /rotation/commit': {
        const apply = (at: string, set: (envelope: string, revision: number) => void) => {
          const item = staged.get(at)
          if (item) set(String(item.envelope), Number(item.revision))
        }
        apply(`families|${family.id}|name`, (name, revision) =>
          Object.assign(family, { name, revision }),
        )
        for (const item of wallets) {
          for (const field of ['name', 'amount']) {
            apply(`wallets|${item.id}|${field}`, (envelope, revision) =>
              Object.assign(item, { [field]: envelope, revision }),
            )
          }
        }
        for (const member of members) {
          apply(`family_members|${member.id}|display_name`, (name, revision) =>
            Object.assign(member, { name, revision }),
          )
        }
        const wraps = body.member_keys as { user_id: string; wrapped_private_key: string }[]
        Object.assign(family, {
          publicKey: body.public_key,
          keyVersion: body.key_version,
          wrap: wraps.find((item) => item.user_id === ACCOUNT.id)!.wrapped_private_key,
        })
        Object.assign(secret, {
          wrapped: body.secret_wrapped_private_key,
          kek: body.secret_kek,
          generation: body.secret_generation,
        })
        rotationRequired = null
        return reply({ key_version: family.keyVersion })
      }
      case 'POST /leave':
        backend.family = null
        return reply(null)
      default:
        return route.fallback()
    }
  })
}

/** A full-window picture, attached to the report and kept with the test's output. */
async function shot(page: Page, testInfo: TestInfo, name: string) {
  // Sheets and dialogs slide in for half a second.
  // eslint-disable-next-line playwright/no-wait-for-timeout -- no state to wait for, only motion
  await page.waitForTimeout(700)
  const path = testInfo.outputPath(`${name}.png`)
  await page.screenshot({ path })
  await testInfo.attach(name, { path, contentType: 'image/png' })
}

test('shares a family wallet, removes a member, rotates the key and leaves', async ({
  page,
}, testInfo) => {
  const backend = await signIn(page, '/family/create')
  await fakeFamily(page, backend)

  await page.getByRole('textbox', { name: 'Name' }).fill('Oratakashi Family')
  await page.getByRole('button', { name: 'Create Family' }).click()
  await page.getByRole('link', { name: 'View Family Emergency Kit' }).click({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Save Secret Key' }).click()
  await page.getByRole('checkbox', { name: 'I stored my Family Secret Key somewhere safe' }).check()
  await page.getByRole('link', { name: 'Go to Family' }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'Oratakashi Family' })).toBeVisible()
  await expect(page.getByText('Family · 2 members')).toBeVisible()

  // Compare Utami's safety number, which is what lets their name and keys be trusted.
  await page.getByRole('button', { name: 'Verify' }).click()
  await page.getByRole('button', { name: 'The numbers match' }).click()
  await expect(page.getByText('Utami').last()).toBeVisible()
  await shot(page, testInfo, '01-family')

  // A family wallet, shared with Utami.
  await page.getByRole('button', { name: 'Add family wallet' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Uang Rumah')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Create|Add wallet/ })
    .click()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname.startsWith('/wallets/'))
  await page.getByRole('tab', { name: 'Member' }).click()
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByRole('option', { name: /Utami/ }).click()
  await page.getByRole('button', { name: 'Add 1' }).click()
  await expect(page.getByText('Members · 2')).toBeVisible()
  await shot(page, testInfo, '02-wallet-members')

  await page.getByRole('button', { name: 'Remove Utami from this wallet' }).click()
  await shot(page, testInfo, '03-wallet-remove')
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText('Members · 1')).toBeVisible()

  // Back to the family: the settings, and a new name.
  await page.getByRole('link', { name: 'Family', exact: true }).first().click()
  await page.getByRole('button', { name: 'Edit family' }).click()
  await shot(page, testInfo, '04-edit-family')
  await page.getByRole('button', { name: /^Family name/ }).click()
  await shot(page, testInfo, '04c-family-name')
  await page.getByRole('textbox', { name: 'Family name' }).fill('Keluarga Orata')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('The family was renamed.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { level: 1, name: 'Keluarga Orata' })).toBeVisible()

  // Remove Utami, then rotate; the Secret Key Utami knows is replaced.
  await page.getByRole('button', { name: 'Manage', exact: true }).click()
  await shot(page, testInfo, '04b-manage-menu')
  await page.getByRole('button', { name: 'Remove from family' }).click()
  await shot(page, testInfo, '05-remove-member')
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText('Utami was removed.')).toBeVisible()
  await shot(page, testInfo, '06-rotate')
  await page.getByRole('dialog').getByRole('button', { name: 'Rotate key' }).click()

  await expect(page).toHaveURL((url) => url.pathname === '/family/create/kit', {
    timeout: 90_000,
  })
  await shot(page, testInfo, '07-new-secret-key')
  await page.getByRole('button', { name: 'Save Secret Key' }).click()
  await page.getByRole('checkbox', { name: 'I stored my Family Secret Key somewhere safe' }).check()
  await page.getByRole('link', { name: 'Go to Family' }).click()
  await expect(page.getByText('Family · 1 member')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Keluarga Orata' })).toBeVisible()
  await shot(page, testInfo, '08-after-rotation')

  await page.getByRole('button', { name: 'Edit family' }).click()
  await shot(page, testInfo, '08b-edit-menu')
  await page.getByRole('button', { name: 'Leave family' }).click()
  await shot(page, testInfo, '09-leave')
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/family/start')
  await shot(page, testInfo, '10-left')
})
