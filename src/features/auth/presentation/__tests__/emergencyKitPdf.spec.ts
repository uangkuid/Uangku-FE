import { describe, expect, it } from 'vitest'
import { jsPDF } from 'jspdf'
import { drawEmergencyKit } from '../emergencyKitPdf'

const KIT = {
  name: 'Budi Santoso',
  email: 'budi@uangku.id',
  secretKey: 'UANGKU-ABC123-DEF456-GH789-JK012-MN345',
  signInUrl: 'https://app.uangku.com/login',
  createdOn: new Date(2026, 11, 1),
}

/** The page's drawing instructions, uncompressed, so its text can be read back. */
function pageOf(kit: typeof KIT) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  drawEmergencyKit(pdf, kit)
  return { text: pdf.output(), pages: pdf.getNumberOfPages() }
}

describe('Emergency Kit PDF', () => {
  it('holds what is needed to sign in, on one page', () => {
    const { text, pages } = pageOf(KIT)

    expect(pages).toBe(1)
    expect(text).toContain(`(${KIT.secretKey}) Tj`)
    expect(text).toContain(`(${KIT.email}) Tj`)
    expect(text).toContain(`(${KIT.signInUrl}) Tj`)
    expect(text).toContain('(Created for Budi Santoso on 1 December 2026) Tj')
  })

  it('leaves out a name the built-in font cannot draw', () => {
    const { text } = pageOf({ ...KIT, name: '山田太郎' })

    expect(text).toContain('(Created on 1 December 2026) Tj')
  })
})
