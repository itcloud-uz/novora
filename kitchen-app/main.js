// NOVORA Oshxona: asosiy dasturdagi /oshxona sahifasini alohida oynada ochadi. O'zida ma'lumot saqlamaydi.
const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT = 'http://localhost:3000'
const file = () => path.join(app.getPath('userData'), 'server.txt')
const read = () => { try { return fs.readFileSync(file(), 'utf8').trim() || DEFAULT } catch { return DEFAULT } }

/** «192.168.1.5» yoki «192.168.1.5:3000» → «http://192.168.1.5:3000» */
function normalize(text) {
  const raw = String(text).trim()
  if (!raw) return DEFAULT
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`)
    if (!url.port) url.port = '3000'
    return url.origin
  } catch { return null }
}

if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(() => {
  const win = new BrowserWindow({
    title: 'NOVORA Oshxona', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required' }
  })
  win.removeMenu()
  let server = read()
  let timer = null

  const open = () => {
    clearTimeout(timer)
    win.loadURL(`${server}/oshxona`).catch(() => {})
  }
  const offline = () => {
    win.loadFile(path.join(__dirname, 'offline.html'), { query: { server } }).catch(() => {})
    timer = setTimeout(open, 8000)
  }

  win.webContents.on('did-fail-load', (_e, code, _d, _url, main) => { if (main && code !== -3) offline() })
  win.webContents.on('did-navigate', (_e, url, status) => { if (url.startsWith('http') && status >= 400) offline() })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  // Manzil faqat ulanish oynasidan (mahalliy fayldan) o'zgartiriladi
  const local = (e) => e.senderFrame?.url.startsWith('file:')
  ipcMain.on('typing', (e) => { if (local(e)) clearTimeout(timer) })
  ipcMain.handle('connect', (e, text) => {
    if (!local(e)) return false
    const next = normalize(text)
    if (!next) return false
    server = next
    fs.writeFileSync(file(), server)
    open()
    return true
  })
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus() })

  win.once('ready-to-show', () => { win.maximize(); win.show() })
  open()
})

app.on('window-all-closed', () => app.quit())
