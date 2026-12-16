import type { jsPDF } from 'jspdf'
import {
  MUTED,
  PRIMARY,
  WHITE,
  isPrintable,
  kitPainter,
} from '@/features/auth/presentation/emergencyKitPdf'

export const FAMILY_KIT_FILE = 'Uangku-Family-Emergency-Kit.pdf'

export interface FamilyKit {
  familyName: string
  secretKey: string
  createdOn: Date
}

/** Makes the PDF. With `autoPrint` the PDF viewer opens its print dialog by itself. */
export type FamilyKitWriter = (kit: FamilyKit, options?: { autoPrint?: boolean }) => Blob

/**
 * Draws the Family Emergency Kit on one page: the Family Secret Key, with what it opens and how to
 * keep it. It holds no password: the key opens the family, not an account.
 */
export function drawFamilyKit(pdf: jsPDF, kit: FamilyKit) {
  const { write, field, inside } = kitPainter(pdf)

  pdf.setFillColor(...PRIMARY)
  pdf.rect(0, 0, 210, 44, 'F')
  write('Uangku', 18, { size: 14, weight: 'bold', color: WHITE })
  write('Family Emergency Kit', 33, { size: 28, weight: 'bold', color: WHITE })

  const date = kit.createdOn.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  write(`Created on ${date}`, 56, { color: MUTED })
  write(
    'A member needs this Family Secret Key to open the family on a new device. Uangku does not ' +
      'store it and cannot recover it for you. An admin can replace it if it is lost.',
    66,
  )

  // The name is drawn only when the built-in font can: anything else would come out as noise.
  const name = isPrintable(kit.familyName) ? kit.familyName : 'Your family'
  field('FAMILY NAME', 86, 13)
  write(name, 97.5, { size: 12, ...inside })

  field('FAMILY SECRET KEY', 112, 20)
  write(kit.secretKey, 127.5, { size: 15, font: 'courier', weight: 'bold', ...inside })

  write('Keep it safe', 150, { size: 14, weight: 'bold', color: PRIMARY })
  const steps = [
    'Print this page, or keep the file somewhere only you can reach, such as a password manager.',
    'Share it only with people you want in the family, and only in person.',
    'Never send it in a message. Uangku will never ask you for it.',
  ]
  steps.forEach((step, index) => write(`${index + 1}.  ${step}`, 160 + index * 10))
}

let loading: Promise<FamilyKitWriter> | null = null

/** Loads the PDF library, only on the screen that needs it; once loaded, writing is immediate. */
export function loadFamilyKitWriter(): Promise<FamilyKitWriter> {
  loading ??= import('jspdf').then(
    ({ jsPDF }): FamilyKitWriter =>
      (kit, { autoPrint = false } = {}) => {
        const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
        pdf.setProperties({ title: 'Uangku Family Emergency Kit' })
        drawFamilyKit(pdf, kit)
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
