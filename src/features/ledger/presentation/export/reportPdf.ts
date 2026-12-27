import type { jsPDF } from 'jspdf'
import { toIso } from '@/core/common/date'
import { fullDate } from '../ledgerView'
import montserratSemiBold from './fonts/Montserrat-SemiBold.ttf'
import poppinsMedium from './fonts/Poppins-Medium.ttf'
import poppinsRegular from './fonts/Poppins-Regular.ttf'
import poppinsSemiBold from './fonts/Poppins-SemiBold.ttf'
import { SHAPES, type PdfShape } from './pdfShapes'
import type { ReportFile, ReportGroup, ReportLine, ReportTable } from './reportFile'

/* The PDF of a report. It is drawn in the design's px: an A4 page is 794 by 1123 of them. */

type Rgb = [number, number, number]
// The light theme's roles (`assets/tokens.css`): paper has no dark mode.
const COLORS = {
  'surface-container-lowest': [255, 255, 255],
  'surface-container-low': [241, 244, 249],
  'on-surface': [16, 33, 46],
  'on-surface-variant': [65, 71, 77],
  'primary-container': [202, 230, 255],
  'on-primary-container': [0, 75, 111],
  'secondary-container': [211, 229, 245],
  'on-secondary-container': [56, 73, 86],
  'tertiary-container': [235, 221, 255],
  'on-tertiary-container': [76, 65, 98],
  'warning-container': [255, 220, 195],
  'on-warning-container': [108, 58, 7],
  'brand-gold': [242, 183, 5],
  'logo-blue': [45, 156, 219],
} satisfies Record<string, Rgb>
type Color = keyof typeof COLORS

const FONTS = {
  regular: { url: poppinsRegular, file: 'Poppins-Regular.ttf', family: 'Poppins' },
  medium: { url: poppinsMedium, file: 'Poppins-Medium.ttf', family: 'PoppinsMedium' },
  semibold: { url: poppinsSemiBold, file: 'Poppins-SemiBold.ttf', family: 'PoppinsSemiBold' },
  display: { url: montserratSemiBold, file: 'Montserrat-SemiBold.ttf', family: 'Montserrat' },
}
type Font = keyof typeof FONTS

const LEFT = 40
const WIDTH = 714
const RIGHT = LEFT + WIDTH
/** Where the content ends, above the footer. */
const BOTTOM = 1060
/** Where a page after the first starts. */
const TOP = 116
/** Of the text in a table, from the sides of the page's content. */
const INSET = 20
const COLUMN_GAP = 8
/** Between the blocks of a page. */
const GAP = 10

const ICONS: Record<ReportFile['report'], PdfShape> = {
  'trial-balance': SHAPES.table,
  'profit-and-loss': SHAPES.trend,
  'balance-sheet': SHAPES.scales,
  'general-ledger': SHAPES.book,
  journal: SHAPES.book,
}

const CHIPS: Record<string, 'primary' | 'secondary' | 'tertiary'> = {
  Wallets: 'primary',
  Assets: 'primary',
  Expense: 'tertiary',
}

/** What the fonts here have no letter for: emoji, other scripts and a few Latin ones. */
const UNDRAWABLE =
  /[^\x20-\x7e\xa0-\u0107\u010a-\u011b\u011e-\u0123\u0128-\u0131\u0136\u0137\u0139-\u0148\u014c-\u015b\u015e-\u0165\u0168-\u017e\u0218-\u021b\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122\u2212]/gu

const oneLine = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim()

/** The text as the PDF can show it, a dash when nothing of it is left. */
export function drawable(text: string) {
  return text && (oneLine(oneLine(text).replace(UNDRAWABLE, '')) || '-')
}

/** Whether the PDF would leave out letters that a CSV keeps. */
export function losesLetters({ book, tables }: Pick<ReportFile, 'book' | 'tables'>) {
  const loses = (text: string) => oneLine(text).search(UNDRAWABLE) >= 0
  return (
    loses(book) ||
    tables.some(
      ({ caption, groups }) =>
        loses(caption?.name ?? '') ||
        groups.some(({ rows }) => rows.some((row) => row.some(({ cells }) => cells.some(loses)))),
    )
  )
}

/** A square of 100 with round corners, as the stickers have it. */
const SQUARE: PdfShape = {
  size: 100,
  path: 'M28 0 L72 0 C87.5 0 100 12.5 100 28 L100 72 C100 87.5 87.5 100 72 100 L28 100 C12.5 100 0 87.5 0 72 L0 28 C0 12.5 12.5 0 28 0 Z',
}

/** The drawing tools: text by its box, rounded boxes, and the shapes of the design system. */
function painter(pdf: jsPDF) {
  const fill = (color: Color) => pdf.setFillColor(...(COLORS[color] as Rgb))

  function use(font: Font, size: number, color: Color = 'on-surface') {
    pdf.setFont(FONTS[font].family, 'normal')
    pdf.setFontSize(size * 0.75)
    pdf.setTextColor(...(COLORS[color] as Rgb))
  }

  function measure(text: string, font: Font, size = 12) {
    use(font, size)
    return pdf.getTextWidth(text)
  }

  /** One line of text in a box from `top`; `x` is its right edge when it ends there. */
  function write(
    text: string,
    x: number,
    top: number,
    options: { font?: Font; size?: number; line?: number; color?: Color; end?: boolean } = {},
  ) {
    const { font = 'regular', size = 12, line = 16, color, end = false } = options
    use(font, size, color)
    const width = pdf.getTextWidth(text)
    // Capitals and digits, 0.7 of the size high, stand in the middle of the line.
    pdf.text(text, end ? x - width : x, top + line / 2 + size * 0.35)
    return width
  }

  function split(text: string, width: number, font: Font = 'regular', size = 12): string[] {
    if (!text) return ['']
    use(font, size)
    return pdf.splitTextToSize(drawable(text), width) as string[]
  }

  /** On one line, cut off where it does not fit. */
  function clip(text: string, width: number, font: Font, size = 12) {
    let shown = drawable(text)
    use(font, size)
    if (pdf.getTextWidth(shown) <= width) return shown
    while (shown && pdf.getTextWidth(`${shown}…`) > width) shown = shown.slice(0, -1)
    return `${shown.trimEnd()}…`
  }

  /** `radii` from the top left corner clockwise, or one for all. */
  function box(
    x: number,
    y: number,
    width: number,
    height: number,
    color: Color,
    radii: number | [number, number, number, number],
  ) {
    const [a, b, c, d] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii
    const right = x + width
    const bottom = y + height
    // How far a curve's handles are from its corner to make a quarter of a circle.
    const k = 0.4477
    fill(color)
    pdf.path([
      { op: 'm', c: [x + a, y] },
      { op: 'l', c: [right - b, y] },
      { op: 'c', c: [right - b * k, y, right, y + b * k, right, y + b] },
      { op: 'l', c: [right, bottom - c] },
      { op: 'c', c: [right, bottom - c * k, right - c * k, bottom, right - c, bottom] },
      { op: 'l', c: [x + d, bottom] },
      { op: 'c', c: [x + d * k, bottom, x, bottom - d * k, x, bottom - d] },
      { op: 'l', c: [x, y + a] },
      { op: 'c', c: [x, y + a * k, x + a * k, y, x + a, y] },
      { op: 'h' },
    ])
    pdf.fill()
  }

  /** A shape `size` wide around a point, turned by `angle` degrees. */
  function shape(
    { size: drawn, path }: PdfShape,
    [centerX, centerY]: [number, number],
    size: number,
    color: Color,
    { angle = 0, height = drawn, outlined = false } = {},
  ) {
    const scale = size / drawn
    const turn = (angle * Math.PI) / 180
    const place = (x: number, y: number) => {
      const across = (x - drawn / 2) * scale
      const down = (y - height / 2) * scale
      return [
        centerX + across * Math.cos(turn) - down * Math.sin(turn),
        centerY + across * Math.sin(turn) + down * Math.cos(turn),
      ]
    }
    const steps = path.match(/[MLCZ][^MLCZ]*/g) ?? []
    fill(color)
    pdf.path(
      steps.map((step) => {
        if (step.startsWith('Z')) return { op: 'h' }
        const numbers = step.slice(1).trim().split(' ').map(Number)
        const points: number[] = []
        for (let i = 0; i < numbers.length; i += 2)
          points.push(...place(numbers[i]!, numbers[i + 1]!))
        return { op: step.charAt(0).toLowerCase(), c: points }
      }),
    )
    if (!outlined) {
      pdf.fillEvenOdd()
      return
    }
    pdf.setDrawColor(...(COLORS['on-surface'] as Rgb))
    pdf.setLineWidth(1)
    pdf.setLineJoin('round')
    pdf.fillStroke()
  }

  return { measure, write, split, clip, box, shape }
}

/** Draws a report on as many pages as it takes. */
export function drawReport(pdf: jsPDF, file: ReportFile, createdOn: Date) {
  const { measure, write, split, clip, box, shape } = painter(pdf)
  const logo = (x: number, y: number) =>
    shape(SHAPES.logo, [x + 52, y + 20], 104, 'logo-blue', { height: 59 })

  let y = 0
  /** A page after the first with nothing but the names of the columns on it: no other has more room. */
  let fresh = false

  function firstPage() {
    box(LEFT, 40, WIDTH, 164, 'surface-container-low', 32)
    logo(64, 62)
    write(file.title, 64, 120, { font: 'display', size: 45, line: 52 })
    shape(SHAPES.burst, [590, 91], 72, 'brand-gold', { angle: -8, outlined: true })
    shape(SQUARE, [642, 137], 84, 'primary-container', { angle: 8, outlined: true })
    shape(ICONS[file.report], [642, 137], 39, 'on-primary-container', { angle: 8 })
    shape(SHAPES.scallop, [712, 78], 60, 'tertiary-container', { angle: -6, outlined: true })

    let x = LEFT
    for (const [index, fact] of [file.period, file.book, 'Amounts in rupiah (Rp)'].entries()) {
      const first = index === 0
      const text = clip(fact, 300, 'semibold')
      const color = first ? 'on-primary-container' : 'on-surface-variant'
      const width = measure(text, 'semibold') + 24
      box(x, 220, width, 28, first ? 'primary-container' : 'surface-container-low', 14)
      write(text, x + 12, 226, { font: 'semibold', color })
      x += width + 8
    }
    y = 264
  }

  function nextPage() {
    pdf.addPage()
    box(LEFT, 40, WIDTH, 56, 'surface-container-low', 20)
    logo(60, 48)
    const color = 'on-surface-variant'
    const width = write(file.period, RIGHT - INSET, 60, { color, end: true })
    write(file.title, RIGHT - INSET - width - 12, 56, {
      font: 'semibold',
      size: 16,
      line: 24,
      end: true,
    })
    y = TOP
    fresh = true
  }

  function note({ title, text }: ReportFile['notes'][number]) {
    const color = 'on-warning-container'
    const lines = split(text, WIDTH - 64)
    const height = 28 + Math.max((title ? 22 : 0) + lines.length * 16, 24)
    box(LEFT, y, WIDTH, height, 'warning-container', 20)
    shape(SHAPES.warning, [LEFT + 26, y + 26], 24, color)
    let top = y + 14
    if (title) {
      write(title, LEFT + 50, top, { font: 'semibold', size: 14, line: 20, color })
      top += 22
    } else if (lines.length === 1) {
      top += 4
    }
    for (const line of lines) {
      write(line, LEFT + 50, top, { color })
      top += 16
    }
    y += height + GAP
  }

  function table({ caption, columns, continued, padding, strong, groups, total }: ReportTable) {
    const taken = columns.reduce((sum, { width = 0 }) => sum + width + COLUMN_GAP, -COLUMN_GAP)
    let left = LEFT + INSET
    const places = columns.map(({ label, width = WIDTH - 2 * INSET - taken, amount }) => {
      const place = { label, left, width, amount }
      left += width + COLUMN_GAP
      return place
    })

    /** Text wraps in its column; an amount stays on one line, smaller if it must. */
    function cells(
      values: string[],
      top: number,
      options: { font?: Font; size?: number; line?: number; color?: Color; last?: Font } = {},
    ) {
      const { font = 'regular', size = 12, last = font, ...rest } = options
      for (const [index, { left: x, width, amount }] of places.entries()) {
        const value = values[index]
        if (!value) continue
        const style = { ...rest, font: index === places.length - 1 ? last : font }
        if (!amount) {
          write(clip(value, width, style.font, size), x, top, { ...style, size })
          continue
        }
        const fits = Math.min(size, (size * width) / measure(value, style.font, size))
        write(value, x + width, top, { ...style, size: fits, end: true })
      }
    }
    function heads() {
      for (const { label, left: x, width, amount } of places) {
        write(label, amount ? x + width : x, y, {
          font: 'medium',
          color: 'on-surface-variant',
          end: amount,
        })
      }
      y += 16 + GAP
    }

    const captionLines = caption ? split(caption.name, WIDTH - 170, 'semibold', 16) : []
    /** The account a table is of, again where it goes on. */
    function named(kind = '') {
      if (!caption) return
      y += 6
      for (const [index, name] of captionLines.entries()) {
        const width = write(name, LEFT + 14, y, { font: 'semibold', size: 16, line: 24 })
        if (index === captionLines.length - 1) {
          write(kind, LEFT + 14 + width + 8, y + 5, { color: 'on-surface-variant' })
        }
        y += 24
      }
      y += GAP
    }

    /** The next page, with what its first rows need to be read. */
    function goOn() {
      nextPage()
      named('Continued')
      heads()
    }

    /** Every line of a row with its text broken where the column ends. */
    function measured(row: ReportLine[]) {
      const lines = row.map(({ cells: values, indented }) => {
        const parts = values.map((value, index) => {
          const { width, amount } = places[index]!
          const inset = index === indented ? 14 : 0
          return { inset, lines: amount ? [value] : split(value, width - inset) }
        })
        return { parts, height: 16 * Math.max(...parts.map((part) => part.lines.length)) }
      })
      const text = lines.reduce((sum, { height }) => sum + height + 2, -2)
      return { lines, height: text + 2 * padding }
    }

    function drawRow({ lines }: ReturnType<typeof measured>, top: number) {
      let at = top + padding
      for (const { parts, height } of lines) {
        const deepest = height / 16
        for (let part = 0; part < deepest; part++) {
          for (const [index, { inset, lines: texts }] of parts.entries()) {
            const { left: x, amount } = places[index]!
            const text = texts[part]
            if (text && !amount) write(text, x + inset, at + part * 16)
          }
        }
        cells(
          parts.map(({ lines: texts }, index) => (places[index]!.amount ? (texts[0] ?? '') : '')),
          at,
          { last: strong ? 'semibold' : 'regular' },
        )
        at += height + 2
      }
    }

    /** A row, or as many as it takes when its text is too long for a page. */
    function pieces(row: ReportLine[], room: number) {
      const whole = measured(row)
      if (whole.height <= room) return [whole]
      const most = Math.max(Math.floor((room - 2 * padding) / 16), 1)
      return whole.lines.flatMap(({ parts, height }) =>
        Array.from({ length: Math.ceil(height / 16 / most) }, (_, piece) => {
          const lines = parts.map((part) => ({
            ...part,
            lines: part.lines.slice(piece * most, (piece + 1) * most),
          }))
          const deepest = Math.max(...lines.map((part) => part.lines.length))
          return {
            lines: [{ parts: lines, height: 16 * deepest }],
            height: 16 * deepest + 2 * padding,
          }
        }),
      )
    }

    /** Rows on their panel; those that do not fit go on on the next page, under the same names. */
    function group({ title, rows, total: subtotal }: ReportGroup) {
      const above = title ? 38 : 6
      const below = subtotal ? 36 : 6
      const names = caption ? 16 + captionLines.length * 24 : 0
      const room = BOTTOM - TOP - names - 16 - GAP - above - below
      let rest = rows.flatMap((row) => pieces(row, room))
      for (;;) {
        let height = above
        let count = 0
        for (const row of rest) {
          const next = height + row.height + (count ? 2 : 0)
          const ends = count === rest.length - 1
          if (y + next + (ends ? below : 6) > BOTTOM) break
          height = next
          count++
        }
        const fits = rest.length ? count > 0 : y + above + below <= BOTTOM
        if (!fits && !fresh) {
          goOn()
          continue
        }
        // Only under names that fill the page themselves.
        if (!count && rest.length) {
          height += rest[0]!.height
          count = 1
        }
        const shown = rest.slice(0, count)
        rest = rest.slice(count)
        const whole = height + (rest.length ? 6 : below)
        box(LEFT, y, WIDTH, whole, 'surface-container-low', 20)
        if (title) {
          const tone = CHIPS[title] ?? 'secondary'
          const width = measure(title, 'semibold') + 24
          box(LEFT + 8, y + 8, width, 24, `${tone}-container`, 12)
          write(title, LEFT + 20, y + 12, { font: 'semibold', color: `on-${tone}-container` })
        }
        let top = y + above
        for (const [index, row] of shown.entries()) {
          const over = index ? 4 : 14
          const under = index === shown.length - 1 ? 14 : 4
          box(LEFT + 6, top, WIDTH - 12, row.height, 'surface-container-lowest', [
            over,
            over,
            under,
            under,
          ])
          drawRow(row, top)
          top += row.height + 2
        }
        if (!rest.length && subtotal) cells(subtotal, y + whole - 26, { font: 'semibold' })
        y += whole + GAP
        fresh = false
        if (!rest.length) return
        goOn()
      }
    }

    // Never the names of a table alone at the end of a page.
    const first = groups[0]?.rows[0]
    const start =
      (caption ? captionLines.length * 24 + 6 + GAP : 0) +
      (continued ? 0 : 16 + GAP) +
      (first ? measured(first).height : 0) +
      80
    if (!fresh && y + start > BOTTOM) nextPage()
    named(caption?.kind)
    if (!continued) heads()
    groups.forEach(group)

    if (y + 44 > BOTTOM) goOn()
    box(LEFT, y, WIDTH, 44, 'primary-container', 20)
    cells(total, y + 12, {
      font: 'semibold',
      size: 14,
      line: 20,
      color: 'on-primary-container',
    })
    y += 44 + GAP
    fresh = false
  }

  firstPage()
  file.notes.forEach(note)
  file.tables.forEach(table)

  const pages = pdf.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page)
    const color = 'on-surface-variant'
    write(`Made with Orata on ${fullDate(toIso(createdOn))}`, LEFT, 1076, { color })
    write(`Page ${page} of ${pages}`, RIGHT, 1076, { font: 'semibold', color, end: true })
  }
}

export type ReportPdfWriter = (file: ReportFile, createdOn: Date) => Blob

/** The bytes of a font as text, which is how the PDF library takes them. */
async function loadFont({ url, file, family }: (typeof FONTS)[Font]) {
  const response = await fetch(url)
  const bytes = new Uint8Array(await response.arrayBuffer())
  // A host that answers with the app's own page for a file it does not have says 200 too.
  if (!response.ok || bytes[1] !== 1 || bytes[0] || bytes[2]) throw new Error(`No font at ${url}`)
  let data = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    data += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return { file, family, data }
}

let loading: Promise<ReportPdfWriter> | null = null

/** Loads the PDF library and its fonts, only for who exports; once loaded, writing is immediate. */
export function loadReportPdf(): Promise<ReportPdfWriter> {
  loading ??= Promise.all([import('jspdf'), ...Object.values(FONTS).map(loadFont)]).then(
    ([{ jsPDF }, ...fonts]): ReportPdfWriter =>
      (file, createdOn) => {
        const pdf = new jsPDF({
          unit: 'px',
          format: 'a4',
          hotfixes: ['px_scaling'],
          compress: true,
          putOnlyUsedFonts: true,
        })
        for (const { file: name, family, data } of fonts) {
          pdf.addFileToVFS(name, data)
          pdf.addFont(name, family, 'normal')
        }
        pdf.setProperties({ title: `${file.title}, ${file.period}`, creator: 'Orata' })
        drawReport(pdf, file, createdOn)
        return pdf.output('blob')
      },
    (error: unknown) => {
      loading = null
      throw error
    },
  )
  return loading
}
