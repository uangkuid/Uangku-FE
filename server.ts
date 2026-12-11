
import { resolve, extname, sep } from 'node:path'
import { stat } from 'node:fs/promises'

const port = Number(Bun.env.PORT || 3000)
const dist = resolve(import.meta.dir, 'dist')
const indexPath = resolve(dist, 'index.html')

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
}

const indexFile = Bun.file(indexPath)

if (!(await indexFile.exists())) {
  throw new Error('dist/index.html not found. Run bun run build first.')
}

const server = Bun.serve({
  port,
  hostname: '0.0.0.0',

  async fetch(req) {
    const url = new URL(req.url)

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      })
    }

    if (url.pathname === '/health') {
      return Response.json({ status: 'ok' })
    }

    let pathname: string

    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      return new Response('Bad Request', { status: 400 })
    }

    const relativePath = pathname === '/'
      ? 'index.html'
      : pathname.replace(/^\/+/, '')

    const filePath = resolve(dist, relativePath)

    if (
      filePath !== dist &&
      !filePath.startsWith(dist + sep)
    ) {
      return new Response('Forbidden', { status: 403 })
    }

    try {
      const fileStat = await stat(filePath)

      if (fileStat.isFile()) {
        const file = Bun.file(filePath)

        return new Response(req.method === 'HEAD' ? null : file, {
          headers: {
            'Content-Type':
              mimeTypes[extname(filePath)] || 'application/octet-stream',
            'Cache-Control': relativePath === 'index.html'
              ? 'no-cache'
              : relativePath.startsWith('assets/')
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=3600',
          },
        })
      }
    } catch {
      // File not found, continue to SPA fallback.
    }

    if (
      req.headers.get('accept')?.includes('text/html') &&
      !pathname.startsWith('/api/') &&
      !extname(pathname)
    ) {
      return new Response(req.method === 'HEAD' ? null : indexFile, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
      })
    }

    return new Response('Not Found', { status: 404 })
  },
})

console.log(`Uangku FE listening on ${server.url}`)
