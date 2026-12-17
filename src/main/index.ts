import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import type { Server } from 'node:http'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createApi, type Host, type Session } from './api'
import { check, now, openDb, tx, type DB } from './db'
import { autoBackup, lastBackup, reportTick, sendReport } from './jobs'
import { receiptHtml } from './receipt'
import { getSettings } from './services/auth'
import { getSale } from './services/sales'
import { keepInTray, showWindow } from './tray'
import { localAddresses, startWeb } from './web'

// Sinov uchun boshqa papka ko'rsatish mumkin
if (process.env.NOVORA_DATA) app.setPath('userData', process.env.NOVORA_DATA)

const PORT = Number(process.env.NOVORA_PORT) || 3000

let win: BrowserWindow

async function printHtml(html: string, printer: string, paperWidth: number): Promise<void> {
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: true } })
  try {
    await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const height = (await page.webContents.executeJavaScript('document.body.scrollHeight')) as number
    await new Promise<void>((resolve, reject) => {
      page.webContents.print({
        silent: !!printer,
        deviceName: printer || undefined,
        margins: { marginType: 'none' },
        pageSize: { width: paperWidth * 1000, height: Math.max(50_000, Math.ceil(height * 264.6) + 5_000) }
      }, (ok, reason) => (ok || /cancel/i.test(reason) ? resolve() : reject(new Error(`Chek chop etilmadi: ${reason}`))))
    })
  } finally {
    page.destroy()
  }
}

function start(): void {
  const file = join(app.getPath('userData'), 'novora.db')
  const db = openDb(file)
  // Kassa va sayt bir vaqtda yozishi mumkin
  db.exec('PRAGMA busy_timeout = 5000')

  const html = (saleId: number) => receiptHtml(getSale(db, saleId), getSettings(db))
  const print = async (page: string) => {
    const s = getSettings(db)
    await printHtml(page, s.printer, Number(s.paper_width))
  }

  const backupDir = () => getSettings(db).backup_dir || join(app.getPath('userData'), 'zaxira')
  let backupError = ''
  const backup = (force = false) => {
    try {
      autoBackup(db, backupDir(), force)
      backupError = ''
    } catch (e) {
      // Masalan, fleshka sug'urib olingan: dastur ishlayveradi, Sozlamalarda ko'rinadi
      backupError = e instanceof Error ? e.message : String(e)
    }
  }

  const desktop: Session = { user: null, desktop: true }
  let server: Server | null = null
  let lan = false
  const serve = () => {
    lan = getSettings(db).lan === '1'
    server = startWeb({
      port: PORT,
      lan,
      root: join(__dirname, '../renderer'),
      call,
      backup: (path) => { db.prepare('VACUUM INTO ?').run(path) },
      restore: (path) => {
        validateBackup(path)
        // Tiklashdan oldingi holat ham saqlab qolinadi
        const safety = join(app.getPath('userData'), 'tiklashdan-oldin.db')
        rmSync(safety, { force: true })
        db.prepare('VACUUM INTO ?').run(safety)
        restoreInto(db, path)
        desktop.user = null
      }
    }).on('error', (e) => dialog.showErrorBox('Sayt ishga tushmadi',
      `${PORT}-port band bo'lishi mumkin. Kassa ishlayveradi.\n\n${e.message}`))
  }

  const host: Host = {
    db: () => db,
    receiptHtml: html,
    printReceipt: (saleId) => print(html(saleId)),
    testPrint: () => print(receiptHtml({
      id: 0, total: 15000, paid: 15000, discount: 0, card_amount: 0, payment: 'naqd', created_at: now(), cancelled_at: null,
      user_name: 'Sinov', customer: null, due_date: null, kind: 'zal', phone: '', address: '', delivery_fee: 0,
      items: [{ product_id: 0, name: 'Sinov cheki', sale_type: 'dona', qty: 1, price: 15000, total: 15000 }]
    }, getSettings(db))),
    printers: async () => (await win.webContents.getPrintersAsync()).map((p) => p.name),
    info: () => ({
      backup_dir: backupDir(), last_backup: lastBackup(backupDir()), backup_error: backupError,
      urls: lan ? localAddresses().map((ip) => `http://${ip}:${PORT}`) : []
    }),
    checkSettings: (s) => {
      if (!s.backup_dir) return
      check(isAbsolute(s.backup_dir), "Zaxira papkasi to'liq yo'l bo'lsin, masalan D:\\Zaxira")
      try {
        mkdirSync(s.backup_dir, { recursive: true })
      } catch {
        check(false, 'Zaxira papkasini ochib bo\'lmadi')
      }
    },
    applySettings: () => {
      backup()
      if ((getSettings(db).lan === '1') === lan) return
      // Javob yuborilgandan keyin server qayta ochiladi
      setTimeout(() => {
        server?.closeAllConnections()
        server?.close(() => serve())
      }, 300)
    },
    sendReport: () => sendReport(db)
  }

  const call = createApi(host)
  ipcMain.handle('api', async (_e, name: string, args: unknown[]) => {
    try {
      return { ok: true, data: await call(desktop, name, args) }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      return { ok: false, error: message }
    }
  })

  serve()
  backup()
  setInterval(() => backup(), 60 * 60_000)
  const tick = () => { reportTick(db).catch((e) => console.error('Telegram:', e.message)) }
  setInterval(tick, 60_000)
  tick()
  // Dastur yopilayotganda bugungi nusxa yangilanadi
  app.on('before-quit', () => backup(true))

  createWindow()
  // Yashirilgan oyna qayta ochilganda parol so'raladi, xuddi yopib ochilgandek
  keepInTray(win, () => {
    desktop.user = null
    win.webContents.reload()
  })
}

/** Zaxiradagi ma'lumotlarni ochiq bazaga ko'chiradi. */
function restoreInto(db: DB, path: string): void {
  db.prepare('ATTACH DATABASE ? AS backup').run(path)
  db.exec('PRAGMA foreign_keys = OFF')
  try {
    tx(db, () => {
      const tables = db.prepare("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
      for (const { name } of tables) {
        const columns = db.prepare(`SELECT name FROM pragma_table_info(?, 'backup')`).all(name as string).map((c) => `"${c.name}"`).join(', ')
        db.exec(`DELETE FROM main."${name}"`)
        if (columns) db.exec(`INSERT INTO main."${name}" (${columns}) SELECT ${columns} FROM backup."${name}"`)
      }
    })
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('DETACH DATABASE backup')
  }
}

function validateBackup(path: string): void {
  check(existsSync(path), 'Fayl topilmadi')
  let ok = false
  try {
    const src = new DatabaseSync(path, { readOnly: true })
    try {
      const tables = src.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name)
      ok = ['users', 'ingredients', 'products', 'sales', 'cash_entries'].every((t) => tables.includes(t))
        && src.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok'
    } finally {
      src.close()
    }
  } catch {
    ok = false
  }
  check(ok, 'Bu NOVORA zaxira nusxasi emas yoki fayl buzilgan')
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1366, height: 800, minWidth: 1024, minHeight: 640, show: false, title: 'NOVORA',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => { win.maximize(); win.show() })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) showWindow(win) })
  app.whenReady().then(() => {
    if (app.isPackaged) Menu.setApplicationMenu(null)
    start()
  }).catch((e) => {
    dialog.showErrorBox('NOVORA ishga tushmadi', String(e))
    app.quit()
  })
  app.on('window-all-closed', () => app.quit())
}
