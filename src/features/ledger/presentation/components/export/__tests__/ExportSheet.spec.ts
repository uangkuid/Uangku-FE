import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reportAnswer, reportDevice } from '@/core/network/connection'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import { ledgerChoices } from '../../../export/exportChoices'
import type { ReportFile } from '../../../export/reportFile'
import type { ReportPdfWriter } from '../../../export/reportPdf'
import { exportSource, RECORDED } from '../../../export/__tests__/fixtures'
import ExportSheet from '../ExportSheet.vue'

const downloadFile = vi.hoisted(() => vi.fn<(blob: Blob, name: string) => void>())
vi.mock('@/core/platform/files', () => ({ downloadFile }))
const loadReportPdf = vi.hoisted(() => vi.fn<() => Promise<ReportPdfWriter>>())
vi.mock('../../../export/reportPdf', async (original) => ({
  ...(await original<object>()),
  loadReportPdf,
}))
const write = vi.fn<(file: ReportFile, createdOn: Date) => Blob>(() => new Blob(['%PDF']))

enableAutoUnmount(afterEach)
beforeEach(() => {
  downloadFile.mockReset()
  write.mockClear()
  loadReportPdf.mockReset().mockResolvedValue(write)
})
afterEach(() => {
  reportDevice(true)
  reportAnswer()
})

async function open(props: Partial<InstanceType<typeof ExportSheet>['$props']> = {}) {
  const wrapper = mount(ExportSheet, {
    props: { report: 'trial-balance', title: 'Trial balance', source: exportSource(), ...props },
    attachTo: document.body,
  })
  await flushPromises()
  const button = (text: string) => wrapper.findAll('button').find((item) => item.text() === text)!
  const option = (text: string) =>
    wrapper.findAll('label').find((item) => item.text().startsWith(text))!
  const save = async () => {
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => {
      if (wrapper.text().includes('Exporting…')) throw new Error('Still busy')
    })
    await flushPromises()
  }
  return { wrapper, button, option, save }
}

describe('ExportSheet', () => {
  it('makes a PDF of what is on screen, and says where it is', async () => {
    const { wrapper, button, save } = await open()
    expect(wrapper.get('dl').text()).toMatch(/Book\s*Personal\s*Period\s*1 to 31 Dec 2024$/)
    expect(wrapper.text()).toContain("isn't encrypted")
    await save()
    expect(write.mock.calls[0]![0].title).toBe('Trial balance')
    expect(downloadFile).toHaveBeenCalledExactlyOnceWith(
      expect.any(Blob),
      'Orata-Trial-balance-2024-12.pdf',
    )
    expect(document.activeElement?.textContent).toContain('Your file is ready')
    expect(wrapper.text()).toContain('Orata-Trial-balance-2024-12.pdf')

    await button('Export another').trigger('click')
    expect(wrapper.find('form').exists()).toBe(true)
    await button('Cancel').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('makes a CSV without the PDF library', async () => {
    const { option, save } = await open()
    await option('CSV').get('input').setValue()
    await save()
    expect(write).not.toHaveBeenCalled()
    const [blob, name] = downloadFile.mock.calls[0]!
    expect(name).toBe('Orata-Trial-balance-2024-12.csv')
    expect(await blob.text()).toContain('Bank Permata')
  })

  it('offers the parts of the general ledger, and keeps what it leaves out', async () => {
    const source = exportSource({
      transactions: [
        ...RECORDED,
        userTransaction('sealed', { date: '2024-12-05', amount: null, notes: null }),
      ],
    })
    const cash = source.ledger.accounts.get('wallet:w-cash')
    const { wrapper, option, save } = await open({
      report: 'general-ledger',
      title: 'General ledger',
      source,
      choices: ledgerChoices(cash),
    })
    expect(option('Cash').get('input').element.checked).toBe(true)
    for (const [label, name] of [
      ['Journal', 'Orata-Journal-2024-12.pdf'],
      ['All accounts', 'Orata-General-ledger-2024-12.pdf'],
      ['Cash', 'Orata-General-ledger-Cash-2024-12.pdf'],
    ] as const) {
      await option(label).get('input').setValue()
      expect(wrapper.get('dl').text()).toContain('1 transaction not counted.')
      await save()
      expect(downloadFile).toHaveBeenLastCalledWith(expect.any(Blob), name)
      await wrapper
        .findAll('button')
        .find((item) => item.text() === 'Export another')!
        .trigger('click')
    }
  })

  it('says so when it fails, and tries again', async () => {
    const { wrapper, button, save } = await open()
    loadReportPdf.mockRejectedValueOnce(new Error('offline'))
    await save()
    expect(wrapper.get('[role="alert"]').text()).toBe("We couldn't make the file. Try again.")
    expect(downloadFile).not.toHaveBeenCalled()
    expect(button('Try again').exists()).toBe(true)
    await save()
    expect(downloadFile).toHaveBeenCalledOnce()
  })

  it('makes only a CSV while the PDF library cannot be loaded', async () => {
    loadReportPdf.mockRejectedValue(new Error('offline'))
    reportDevice(false)
    const { wrapper, option, save } = await open()
    expect(option('PDF').text()).toContain('Connect to the internet to make a PDF')
    expect(option('PDF').get('input').element.disabled).toBe(true)
    await save()
    expect(downloadFile).toHaveBeenCalledWith(expect.any(Blob), 'Orata-Trial-balance-2024-12.csv')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('still makes a PDF offline when the library was loaded on a second try', async () => {
    loadReportPdf.mockRejectedValueOnce(new Error('offline'))
    const { button, option, save } = await open()
    await save()
    reportDevice(false)
    await button('Export another').trigger('click')
    expect(option('PDF').get('input').element.disabled).toBe(false)
  })

  it('keeps the account that was chosen when the page no longer shows it', async () => {
    const source = exportSource()
    const cash = source.ledger.accounts.get('wallet:w-cash')
    const { wrapper, option, save } = await open({ source, choices: ledgerChoices(cash) })
    await wrapper.setProps({ choices: ledgerChoices(undefined) })
    expect(option('Cash').get('input').element.checked).toBe(true)
    await save()
    expect(downloadFile.mock.calls[0]![1]).toBe('Orata-General-ledger-Cash-2024-12.pdf')
  })

  it('still makes a PDF offline once the library is there', async () => {
    reportDevice(false)
    const { option } = await open()
    expect(option('PDF').get('input').element.disabled).toBe(false)
  })

  it('says that a PDF leaves out emoji', async () => {
    const transactions = [userTransaction('t', { date: '2024-12-01', notes: 'Mie 🍜' })]
    const { option } = await open({
      choices: ledgerChoices(undefined),
      source: exportSource({ transactions }),
    })
    expect(option('PDF').text()).toContain('Leaves out emoji')
  })

  it('saves nothing after it was closed', async () => {
    let finish: (writer: ReportPdfWriter) => void = () => {}
    const { wrapper, button } = await open()
    loadReportPdf.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await wrapper.get('form').trigger('submit')
    expect(button('Exporting…').attributes('disabled')).toBeDefined()
    await button('Cancel').trigger('click')
    finish(write)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(downloadFile).not.toHaveBeenCalled()
  })
})
