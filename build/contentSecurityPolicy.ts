import type { Plugin, ResolvedConfig } from 'vite'

export interface CspSources {
  /** `VITE_API_BASE_URL`. Empty or a path: the API is on the app's own origin. */
  apiBaseUrl?: string
  /** `VITE_STORAGE_ORIGIN`: where the backend's files (avatars, category icons) are served from. */
  storageUrl?: string
}

/**
 * The Content-Security-Policy of the built app: everything a page may load or talk to. It is the
 * second line of defence for a Zero-Knowledge app, where script injected into the page could read
 * the keys in memory or decrypt the remembered Secret Key. Each directive is explained in
 * `docs/security-headers.md`.
 */
export function contentSecurityPolicy({ apiBaseUrl, storageUrl }: CspSources = {}): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'none'"],
    // Only the app's own files: no inline script, no eval.
    'script-src': ["'self'"],
    'style-src': ["'self'"],
    'font-src': ["'self'"],
    // `data:` for the small assets Vite inlines.
    'img-src': ["'self'", 'data:', ...originOf('VITE_STORAGE_ORIGIN', storageUrl)],
    'connect-src': ["'self'", ...originOf('VITE_API_BASE_URL', apiBaseUrl)],
    // The service worker, which opens the app without a connection.
    'worker-src': ["'self'"],
    // The web app manifest, read when the app is installed to a home screen.
    'manifest-src': ["'self'"],
    // The Emergency Kit opens for printing from a `blob:` URL, which inherits this policy, and
    // browsers may show a PDF through an embedded object.
    'object-src': ['blob:'],
    'base-uri': ["'none'"],
    // Forms are handled by the app. A native submit would put a password in a request.
    'form-action': ["'none'"],
  }
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ')
}

/** The policy as an HTTP header, which alone can also forbid framing the app (clickjacking). */
export function contentSecurityPolicyHeader(sources?: CspSources): string {
  return `${contentSecurityPolicy(sources)}; frame-ancestors 'none'`
}

/** The origin to allow for a URL, or none when it is on the app's own origin. */
function originOf(variable: string, value: string | undefined): string[] {
  if (!value || /^\/(?!\/)/.test(value)) return []
  const url = URL.canParse(value) ? new URL(value) : null
  if (url?.protocol !== 'https:' && url?.protocol !== 'http:') {
    throw new Error(`${variable} must be a path or an http(s) URL, not "${value}"`)
  }
  return [url.origin]
}

/**
 * Puts the policy in the built `index.html`, so it holds on any host, and sends it as a header from
 * `vite preview`, as the production host should. The dev server gets none: Vite's hot reload and
 * devtools run inline scripts and styles.
 */
export function contentSecurityPolicyPlugin(): Plugin {
  let config: ResolvedConfig
  const sources = (): CspSources => ({
    apiBaseUrl: config.env.VITE_API_BASE_URL,
    storageUrl: config.env.VITE_STORAGE_ORIGIN,
  })

  return {
    name: 'uangku:content-security-policy',
    configResolved(resolved) {
      config = resolved
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (config.command !== 'build') return html
        const charset = /<meta charset=[^>]*>/i
        // The policy only governs what comes after it, so it goes right at the top of the head.
        if (!charset.test(html)) throw new Error('index.html needs <meta charset> for the policy')
        const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(sources())}">`
        return html.replace(charset, (found) => `${found}\n    ${meta}`)
      },
    },
    configurePreviewServer(server) {
      const header = contentSecurityPolicyHeader(sources())
      server.middlewares.use((_request, response, next) => {
        response.setHeader('Content-Security-Policy', header)
        next()
      })
    },
  }
}
