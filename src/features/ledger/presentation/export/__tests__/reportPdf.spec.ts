import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import { reportFile } from '../reportFile'
import { drawable, losesLetters } from '../reportPdf'
import { exportSource, RECORDED, serveFonts } from './fixtures'

beforeEach(() => {
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const NEW_YEARS_EVE = new Date(2024, 11, 31)

/** Every text drawn, page by page. */
async function draw(file: ReturnType<typeof reportFile>) {
  serveFonts()
  const { jsPDF } = await import('jspdf')
  const { drawReport } = await import('../reportPdf')
  const pdf = new jsPDF({ unit: 'px', format: 'a4', hotfixes: ['px_scaling'] })
  const pages: string[][] = [[]]
  let page = 0
  const tops: number[] = []
  // The built-in font stands in: the real ones are tried below.
  vi.spyOn(pdf, 'setFont').mockReturnValue(pdf)
  const addPage = pdf.addPage.bind(pdf)
  vi.spyOn(pdf, 'addPage').mockImplementation(() => {
    page = pages.push([]) - 1
    return addPage()
  })
  const setPage = pdf.setPage.bind(pdf)
  vi.spyOn(pdf, 'setPage').mockImplementation((next) => {
    page = next - 1
    return setPage(next)
  })
  vi.spyOn(pdf, 'text').mockImplementation((text, _x, y) => {
    pages[page]!.push(String(text))
    tops.push(y)
    return pdf
  })
  drawReport(pdf, file, NEW_YEARS_EVE)
  return { pages, tops }
}

const many = (count: number, notes = 'Belanja') =>
  Array.from({ length: count }, (_, index) =>
    userTransaction(`t${index}`, { date: '2024-12-10', notes: `${notes} ${index}`, amount: 1000 }),
  )

describe('drawReport', () => {
  it('has the title, the period, the book, the figures and the notes', async () => {
    const source = exportSource()
    source.checks = source.checks.filter(({ walletId }) => walletId !== 'w-cash')
    const { pages } = await draw(reportFile({ report: 'trial-balance' }, source))
    expect(pages).toHaveLength(1)
    for (const text of [
      'Trial balance',
      '1 to 31 Dec 2024',
      'Personal',
      'Amounts in rupiah (Rp)',
      'Bank Permata',
      '1.100.000',
      'Made with Orata on 31 Dec 2024',
      'Page 1 of 1',
    ]) {
      expect(pages[0]).toContain(text)
    }
    expect(pages[0]!.join(' ')).toContain("We couldn't check the balance of Cash")
  })

  it('goes on on other pages without losing a row, naming the account and columns again', async () => {
    const source = exportSource({ transactions: [...RECORDED, ...many(90)] })
    const { pages, tops } = await draw(reportFile({ report: 'general-ledger' }, source))
    expect(pages.length).toBeGreaterThan(5)
    const all = pages.flat()
    for (let index = 0; index < 90; index++) {
      // Once in Cash, and once in Food.
      expect(all.filter((text) => text === `Belanja ${index}`)).toHaveLength(2)
    }
    expect(pages[1]).toEqual(expect.arrayContaining(['Cash', 'Continued', 'Date', 'Balance']))
    expect(pages[1]).toContain(`Page 2 of ${pages.length}`)
    expect(Math.max(...tops)).toBeLessThan(1123)
  })

  it.each([
    ['journal', 'after others', RECORDED],
    ['general-ledger', 'after others', RECORDED],
    // The first page has less room than the ones after it.
    ['journal', 'first', []],
    ['general-ledger', 'first', []],
  ] as const)(
    'breaks a note longer than a page over pages in the %s, %s',
    async (report, _place, others) => {
      const words = Array.from({ length: 900 }, (_, index) => `kata${index}`)
      const long = userTransaction('long', {
        date: '2024-12-10',
        notes: words.join(' '),
        amount: 7_654,
      })
      const source = exportSource({ transactions: [...others, long] })
      const { pages, tops } = await draw(reportFile({ report }, source))
      expect(Math.max(...tops)).toBeLessThan(1123)
      const drawn = pages.flat()
      const read = drawn.join(' ').match(/kata\d+/g)!
      // In the ledger once for each of its two accounts.
      expect(read).toEqual(report === 'journal' ? words : [...words, ...words])
      // Of each side, and where nothing else is recorded, in the totals too.
      const amounts = drawn.filter((text) => text === '7.654').length
      expect(amounts).toBeGreaterThanOrEqual(2)
    },
  )

  it('names the account again when only its total goes on', async () => {
    let alone = 0
    for (let count = 15; count < 45; count++) {
      const source = exportSource({ transactions: many(count) })
      const target = { report: 'general-ledger', accountId: 'wallet:w-cash' } as const
      const { pages } = await draw(reportFile(target, source))
      const last = pages[pages.length - 1]!
      if (pages.length < 2 || last.some((text) => text.startsWith('Belanja'))) continue
      alone++
      expect(last).toEqual(expect.arrayContaining(['Cash', 'Continued', 'Closing balance']))
    }
    expect(alone).toBeGreaterThan(0)
  })

  it('keeps the whole of a long name', async () => {
    const name = 'Tabungan pendidikan anak pertama dan kedua di bank daerah '.repeat(3).trim()
    const source = exportSource()
    source.ledger.accounts.get('wallet:w-cash')!.name = name
    const { pages } = await draw(reportFile({ report: 'balance-sheet' }, source))
    expect(pages.flat().join(' ')).toContain(name)
  })

  it('draws a category of results without any', async () => {
    const source = exportSource({ transactions: many(1) })
    const { pages } = await draw(reportFile({ report: 'profit-and-loss' }, source))
    expect(pages[0]).toEqual(expect.arrayContaining(['Income', 'Total income', '−1.000']))
  })
})

describe('the letters of the PDF', () => {
  it('are the ones its fonts have', async () => {
    serveFonts()
    const { jsPDF } = await import('jspdf')
    const { readFile } = await import('node:fs/promises')
    const font = await readFile(
      `${process.cwd()}/src/features/ledger/presentation/export/fonts/Poppins-Regular.ttf`,
      'latin1',
    )
    const pdf = new jsPDF()
    pdf.addFileToVFS('Poppins.ttf', font)
    pdf.addFont('Poppins.ttf', 'Poppins', 'normal')
    pdf.setFont('Poppins', 'normal')
    const { metadata } = pdf.getFont() as unknown as {
      metadata: { characterToGlyph(code: number): number }
    }
    const wrong: string[] = []
    for (let code = 0x20; code < 0x3000; code++) {
      const letter = String.fromCharCode(code)
      // Spaces of any width become one, and an accent joins its letter.
      if (/\s/.test(letter) || letter.normalize('NFC') !== letter) continue
      const drawn = drawable(`a${letter}`) === `a${letter}`
      if (drawn !== metadata.characterToGlyph(code) > 0) wrong.push(code.toString(16))
    }
    expect(wrong).toEqual([])
  })

  it('leave out emoji, and put a dash for a name that has nothing else', () => {
    expect(drawable('Mie  🍜 ayam\nbakso')).toBe('Mie ayam bakso')
    expect(drawable('💰')).toBe('-')
    expect(drawable('')).toBe('')
    const named = (notes: string) =>
      reportFile(
        { report: 'journal' },
        exportSource({ transactions: [userTransaction('t', { date: '2024-12-01', notes })] }),
      )
    expect(losesLetters(named('Café Łódź, Rp 5'))).toBe(false)
    expect(losesLetters(named('Mie 🍜'))).toBe(true)
  })
})

describe('loadReportPdf', () => {
  it('writes a PDF with its own fonts', async () => {
    serveFonts()
    const { loadReportPdf } = await import('../reportPdf')
    const write = await loadReportPdf()
    const blob = write(reportFile({ report: 'journal' }, exportSource()), NEW_YEARS_EVE)
    const text = new TextDecoder('latin1').decode(await blob.arrayBuffer())
    expect(text.startsWith('%PDF-')).toBe(true)
    expect(text).toContain('/FontFile2')
    expect(blob.type).toBe('application/pdf')
  })

  it('tries again after a font failed, also when a page came in its place', async () => {
    const { loadReportPdf } = await import('../reportPdf')
    vi.stubGlobal('fetch', async () => new Response('<!doctype html>'))
    await expect(loadReportPdf()).rejects.toThrow('No font')
    serveFonts()
    await expect(loadReportPdf()).resolves.toBeTypeOf('function')
  })
})
