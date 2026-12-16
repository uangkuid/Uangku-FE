import { describe, expect, it } from 'vitest'
import { jsPDF } from 'jspdf'
import { drawFamilyKit } from '../familyKitPdf'

const KIT = {
  familyName: 'Oratakashi Family',
  secretKey: 'UANGKU-F3WN-P8LC-J6Y-2DA',
  createdOn: new Date(2026, 11, 16),
}

function pageOf(kit: typeof KIT) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  drawFamilyKit(pdf, kit)
  return { text: pdf.output(), pages: pdf.getNumberOfPages() }
}

describe('Family Emergency Kit PDF', () => {
  it('holds the family name and its Secret Key, on one page', () => {
    const { text, pages } = pageOf(KIT)

    expect(pages).toBe(1)
    expect(text).toContain(`(${KIT.secretKey}) Tj`)
    expect(text).toContain(`(${KIT.familyName}) Tj`)
    expect(text).toContain('(Created on 16 December 2026) Tj')
  })

  it('leaves out a name the built-in font cannot draw', () => {
    const { text } = pageOf({ ...KIT, familyName: '山田家' })

    expect(text).not.toContain('山田家')
    expect(text).toContain('(Your family) Tj')
  })
})
