// Sayt: odatda faqat shu kompyuterdan (127.0.0.1); sozlamada yoqilsa, mahalliy tarmoqdan ham.
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { networkInterfaces, tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import type { Session } from './api'
import { today } from './db'

export interface WebOptions {
  port: number
  /** Mahalliy tarmoqdan (telefon) kirishga ruxsat */
  lan?: boolean
  /** Yig'ilgan interfeys papkasi */
  root: string
  call: (session: Session, name: string, args: unknown[]) => Promise<unknown>
  backup: (path: string) => void
  restore: (path: string) => void
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg'
}

async function body(req: IncomingMessage, limit: number): Promise<Buffer> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > limit) throw new Error('Fayl juda katta')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}

/** Vaqtinchalik faylda ishlaydi va oxirida o'chiradi. */
function withTemp<T>(fn: (file: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'novora-'))
  try {
    return fn(join(dir, 'baza.db'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Shu kompyuterning mahalliy tarmoqdagi manzillari. */
export const localAddresses = () => Object.values(networkInterfaces()).flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address)

// Tarmoq sozlamasi o'zgarganda server qayta ochiladi: kirgan foydalanuvchilar chiqib ketmasligi uchun seanslar saqlanadi
const sessions = new Map<string, Session>()

export function startWeb(o: WebOptions): Server {
  const root = resolve(o.root)

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const { port } = server.address() as { port: number }
    const host = req.headers.host ?? ''
    // Boshqa saytlar brauzer orqali bu serverga murojaat qila olmasin
    const names = ['localhost', '127.0.0.1', ...(o.lan ? localAddresses() : [])]
    if (!names.some((n) => host === `${n}:${port}`)) return json(res, 403, { ok: false, error: 'Ruxsat yo\'q' })
    if (req.method === 'POST' && req.headers.origin && req.headers.origin !== `http://${host}`) {
      return json(res, 403, { ok: false, error: 'Ruxsat yo\'q' })
    }

    const path = new URL(req.url ?? '/', `http://${host}`).pathname
    // Oshxona sahifasi alohida seans (cookie) bilan ishlaydi: admin saytidagi seansga tegmaydi
    const kitchen = req.headers['x-panel'] === 'kitchen'
    const cookie = kitchen ? 'novora_k' : 'novora'
    const token = new RegExp(`(?:^|;\\s*)${cookie}=([a-f0-9]{48})`).exec(req.headers.cookie ?? '')?.[1]
    const session: Session = (token && sessions.get(token)) || { user: null }
    session.kitchen = kitchen
    const remote = !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
    session.remote = remote
    const isAdmin = () => o.call(session, 'users.list', []).then(() => true, () => false)

    if (path === '/api' && req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { ok: false, error: 'Noto\'g\'ri so\'rov' })
      try {
        const { name, args } = JSON.parse((await body(req, 1_000_000)).toString('utf8'))
        const data = await o.call(session, String(name), Array.isArray(args) ? args : [])
        if (session.user && (!token || !sessions.has(token))) {
          const fresh = randomBytes(24).toString('hex')
          sessions.set(fresh, session)
          res.setHeader('Set-Cookie', `${cookie}=${fresh}; HttpOnly; SameSite=Strict; Path=/`)
        }
        if (!session.user && token) sessions.delete(token)
        return json(res, 200, { ok: true, data })
      } catch (e) {
        return json(res, 200, { ok: false, error: e instanceof Error ? e.message : String(e) })
      }
    }

    if (path === '/backup' && req.method === 'GET') {
      if (remote || !(await isAdmin())) return json(res, 403, { ok: false, error: 'Ruxsat yo\'q' })
      const data = withTemp((f) => { o.backup(f); return readFileSync(f) })
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="novora-zaxira-${today()}.db"`
      })
      return res.end(data)
    }

    if (path === '/restore' && req.method === 'POST') {
      if (remote || req.headers['content-type'] !== 'application/octet-stream' || !(await isAdmin())) {
        return json(res, 403, { ok: false, error: 'Ruxsat yo\'q' })
      }
      try {
        const data = await body(req, 500_000_000)
        withTemp((f) => { writeFileSync(f, data); o.restore(f) })
        sessions.clear()
        return json(res, 200, { ok: true })
      } catch (e) {
        return json(res, 200, { ok: false, error: e instanceof Error ? e.message : String(e) })
      }
    }

    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'Noto\'g\'ri so\'rov' })
    if (path === '/oshxona/') { res.writeHead(302, { Location: '/oshxona' }); return res.end() }
    const file = resolve(root, `.${path === '/' || path === '/oshxona' ? '/index.html' : path}`)
    if (!file.startsWith(root + sep)) return json(res, 404, { ok: false, error: 'Topilmadi' })
    try {
      const data = await readFile(file)
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'X-Frame-Options': 'DENY' })
      res.end(data)
    } catch {
      json(res, 404, { ok: false, error: 'Topilmadi' })
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error(e)
      if (!res.headersSent) json(res, 500, { ok: false, error: 'Server xatosi' })
    })
  })
  server.listen(o.port, o.lan ? '0.0.0.0' : '127.0.0.1')
  return server
}
