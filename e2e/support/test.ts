import { test as base, expect } from '@playwright/test'

export { expect, type Page } from '@playwright/test'

/**
 * Playwright's `test`, failing any test during which a page broke the Content-Security-Policy. The
 * policy is only there on the built app (`CI=1`); against the dev server nothing is reported.
 */
export const test = base.extend<{ cspViolations: string[] }>({
  cspViolations: [
    async ({ context }, use) => {
      const violations: string[] = []
      await context.exposeBinding('reportCspViolation', (_source, violation: string) => {
        violations.push(violation)
      })
      await context.addInitScript(() => {
        const report = (window as unknown as { reportCspViolation: (violation: string) => void })
          .reportCspViolation
        document.addEventListener('securitypolicyviolation', (event) => {
          report(
            `${event.effectiveDirective} blocked ${event.blockedURI} ` +
              `at ${event.sourceFile}:${event.lineNumber} ${event.sample}`,
          )
        })
      })

      await use(violations)

      expect(violations, 'Content-Security-Policy violations').toEqual([])
    },
    { auto: true },
  ],
})
