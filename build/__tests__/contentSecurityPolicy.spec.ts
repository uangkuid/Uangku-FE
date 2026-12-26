import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy, contentSecurityPolicyHeader } from '../contentSecurityPolicy'

/** The sources of each directive. */
function parse(policy: string) {
  return Object.fromEntries(
    policy.split('; ').map((directive) => {
      const [name, ...sources] = directive.split(' ')
      return [name, sources]
    }),
  )
}

describe('contentSecurityPolicy', () => {
  it('allows only the app own scripts, with no inline script, style or eval', () => {
    const policy = contentSecurityPolicy()

    expect(parse(policy)['script-src']).toEqual(["'self'"])
    expect(parse(policy)['default-src']).toEqual(["'none'"])
    expect(policy).not.toContain('unsafe-')
    expect(policy).not.toContain('*')
  })

  it('takes styles, fonts and the service worker from the app origin alone', () => {
    const policy = parse(contentSecurityPolicy())

    expect(policy['style-src']).toEqual(["'self'"])
    expect(policy['font-src']).toEqual(["'self'"])
    expect(policy['worker-src']).toEqual(["'self'"])
  })

  it('keeps connections on the app origin when the API is there', () => {
    expect(parse(contentSecurityPolicy())['connect-src']).toEqual(["'self'"])
    expect(parse(contentSecurityPolicy({ apiBaseUrl: '/api' }))['connect-src']).toEqual(["'self'"])
  })

  it('adds the origin of an API on a subdomain, and of the file storage', () => {
    const policy = parse(
      contentSecurityPolicy({
        apiBaseUrl: 'https://uangku.com/api',
        storageUrl: 'https://files.uangku.com',
      }),
    )

    expect(policy['connect-src']).toEqual(["'self'", 'https://uangku.com'])
    expect(policy['img-src']).toEqual(["'self'", 'data:', 'https://files.uangku.com'])
  })

  it.each(['uangku.com/api', '//uangku.com/api', 'ftp://uangku.com', 'https://'])(
    'refuses to build with the unusable URL %s',
    (apiBaseUrl) => {
      expect(() => contentSecurityPolicy({ apiBaseUrl })).toThrow('VITE_API_BASE_URL')
    },
  )

  it('forbids framing in the header, which a meta tag cannot', () => {
    expect(contentSecurityPolicy()).not.toContain('frame-ancestors')
    expect(contentSecurityPolicyHeader()).toBe(`${contentSecurityPolicy()}; frame-ancestors 'none'`)
  })
})
