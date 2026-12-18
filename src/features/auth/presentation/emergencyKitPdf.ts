import type { jsPDF } from 'jspdf'

export const EMERGENCY_KIT_FILE = 'Uangku-Emergency-Kit.pdf'

export interface EmergencyKit {
  name: string
  email: string
  secretKey: string
  signInUrl: string
  createdOn: Date
}

/** Makes the PDF. With `autoPrint` the PDF viewer opens its print dialog by itself. */
export type EmergencyKitWriter = (kit: EmergencyKit, options?: { autoPrint?: boolean }) => Blob

// A4 in millimetres.
export const LEFT = 20
export const WIDTH = 170

type Rgb = [number, number, number]
// The light theme's primary, on-surface and on-surface-variant roles (`assets/tokens.css`), and
// white: paper has no dark mode.
export const PRIMARY: Rgb = [39, 99, 137]
const TEXT: Rgb = [24, 28, 32]
export const MUTED: Rgb = [65, 71, 77]
export const WHITE: Rgb = [255, 255, 255]

/** The PDF's built-in fonts only draw Latin-1; anything else would come out as noise. */
export const isPrintable = (text: string) => /^[\x20-\x7e\xa0-\xff]+$/.test(text)

/** The drawing tools the kits share: text, a labelled box, and where text sits inside a box. */
export function kitPainter(pdf: jsPDF) {
  const write = (
    text: string,
    y: number,
    {
      size = 11,
      color = TEXT,
      font = 'helvetica',
      weight = 'normal',
      x = LEFT,
      width = WIDTH,
    }: {
      size?: number
      color?: Rgb
      font?: 'helvetica' | 'courier'
      weight?: 'normal' | 'bold'
      x?: number
      width?: number
    } = {},
  ) => {
    pdf.setFont(font, weight)
    pdf.setFontSize(size)
    pdf.setTextColor(...color)
    pdf.text(pdf.splitTextToSize(text, width) as string[], x, y)
  }

  const field = (label: string, top: number, height: number) => {
    write(label, top, { size: 9, weight: 'bold', color: MUTED })
    pdf.setDrawColor(...PRIMARY)
    pdf.setLineWidth(0.4)
    pdf.roundedRect(LEFT, top + 3, WIDTH, height, 3, 3, 'S')
  }
  const inside = { x: LEFT + 5, width: WIDTH - 10 }

  return { write, field, inside }
}

/**
 * Draws the Emergency Kit on one page: everything needed to sign in on a new device, with the
 * password left blank to be written by hand.
 */
export function drawEmergencyKit(pdf: jsPDF, kit: EmergencyKit) {
  const { write, field, inside } = kitPainter(pdf)

  pdf.setFillColor(...PRIMARY)
  pdf.rect(0, 0, 210, 44, 'F')
  write('Uangku', 18, { size: 14, weight: 'bold', color: WHITE })
  write('Emergency Kit', 33, { size: 28, weight: 'bold', color: WHITE })

  const date = kit.createdOn.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const owner = isPrintable(kit.name) ? ` for ${kit.name}` : ''
  write(`Created${owner} on ${date}`, 56, { color: MUTED })
  write(
    'You need your email, password and Secret Key to sign in on a new device. Uangku does not ' +
      'store your Secret Key and cannot recover it for you.',
    66,
  )

  field('SIGN-IN ADDRESS', 86, 13)
  write(kit.signInUrl, 97.5, { size: 12, ...inside })

  field('EMAIL ADDRESS', 112, 13)
  write(kit.email, 123.5, { size: 12, ...inside })

  field('SECRET KEY', 138, 20)
  write(kit.secretKey, 153.5, { size: 15, font: 'courier', weight: 'bold', ...inside })

  field('PASSWORD', 171, 20)
  write('Write it here by hand.', 181, { size: 9, color: MUTED, ...inside })

  write('Keep it safe', 208, { size: 14, weight: 'bold', color: PRIMARY })
  const steps = [
    'Print this page, or keep the file somewhere only you can reach, such as a password manager.',
    'Write your password on the printed page and store it with your important documents.',
    'Never share your Secret Key. Uangku will never ask you to send it.',
  ]
  steps.forEach((step, index) => write(`${index + 1}.  ${step}`, 218 + index * 10))
}

let loading: Promise<EmergencyKitWriter> | null = null

/** Loads the PDF library, only on the screen that needs it; once loaded, writing is immediate. */
export function loadEmergencyKitWriter(): Promise<EmergencyKitWriter> {
  loading ??= import('jspdf').then(
    ({ jsPDF }): EmergencyKitWriter =>
      (kit, { autoPrint = false } = {}) => {
        const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
        pdf.setProperties({ title: 'Uangku Emergency Kit' })
        drawEmergencyKit(pdf, kit)
        if (autoPrint) pdf.autoPrint()
        return pdf.output('blob')
      },
    (error: unknown) => {
      loading = null
      throw error
    },
  )
  return loading
}
