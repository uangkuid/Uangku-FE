import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import OraNavPanelButton from '../OraNavPanelButton.vue'
import OraPageShell from '../OraPageShell.vue'
import '../navSection'

async function mountAt(path: string) {
  const names = ['home', 'transactions', 'wallets', 'family'] as const
  const component = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      ...names.map((name) => ({ path: `/${name}`, name, component, meta: { section: name } })),
      { path: '/report', name: 'report', component, meta: { section: 'report' as const } },
      {
        path: '/ledger/:account?',
        name: 'ledger',
        component,
        meta: { section: 'report' as const },
      },
      ...['trial-balance', 'profit-and-loss', 'balance-sheet'].map((name) => ({
        path: `/${name}`,
        name,
        component,
        meta: { section: 'report' as const },
      })),
    ],
  })
  await router.push(path)
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(
    {
      components: { OraPageShell, OraNavPanelButton },
      template: '<OraPageShell><main><OraNavPanelButton /></main></OraPageShell>',
    },
    { global: { plugins: [pinia, router] }, attachTo: document.body },
  )
  return { wrapper, router }
}

let cleanUp = () => {}
afterEach(() => {
  cleanUp()
  vi.unstubAllGlobals()
})

describe('the panel beside the navigation rail', () => {
  it("marks the section's screen, also with an account open", async () => {
    const { wrapper } = await mountAt('/ledger/wallet:w1')
    cleanUp = () => wrapper.unmount()
    const panel = wrapper.get('nav[aria-label="Report"]')
    expect(panel.findAll('a').map((link) => link.text())).toEqual([
      'Cashflow',
      'General ledger',
      'Trial balance',
      'Profit and loss',
      'Balance sheet',
    ])
    expect(panel.get('[aria-current="page"]').text()).toBe('General ledger')
    expect(wrapper.find('[aria-label="Report menu"]').exists()).toBe(false)
  })

  it('takes the book and the period along, and nothing else', async () => {
    const { wrapper } = await mountAt('/ledger?book=family&day=2024-12-01&view=journal')
    cleanUp = () => wrapper.unmount()
    const links = wrapper.get('nav[aria-label="Report"]').findAll('a')
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/report',
      '/ledger?book=family&day=2024-12-01',
      '/trial-balance?book=family&day=2024-12-01',
      '/profit-and-loss?book=family&day=2024-12-01',
      '/balance-sheet?book=family&day=2024-12-01',
    ])
  })

  it("is closed and opened by the section's item on the rail", async () => {
    const { wrapper, router } = await mountAt('/ledger')
    cleanUp = () => wrapper.unmount()
    const item = wrapper.get('nav[aria-label="Main"] [aria-current="page"]')
    expect(item.attributes('aria-expanded')).toBe('true')

    await item.trigger('click')
    expect(item.attributes('aria-expanded')).toBe('false')
    expect(wrapper.get('nav[aria-label="Report"]').element.parentElement).toSatisfy(
      (box: HTMLElement) => box.hasAttribute('inert') || box.inert,
    )
    expect(router.currentRoute.value.name).toBe('ledger')
    await item.trigger('click')
    expect(item.attributes('aria-expanded')).toBe('true')
  })

  it('is only there in a section that has several screens', async () => {
    const { wrapper } = await mountAt('/home')
    cleanUp = () => wrapper.unmount()
    expect(wrapper.findAll('nav')).toHaveLength(1)
    expect(wrapper.get('[aria-current="page"]').element.tagName).toBe('A')
  })

  it('is a drawer on a phone, which a choice closes', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('< 40rem'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { wrapper, router } = await mountAt('/report')
    cleanUp = () => wrapper.unmount()
    await wrapper.get('[aria-label="Report menu"]').trigger('click')
    const drawer = document.querySelector('[role="dialog"]')!
    expect(drawer.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('Cashflow')

    drawer.querySelectorAll('a')[1]!.click()
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('ledger')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})
