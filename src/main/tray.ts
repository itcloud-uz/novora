// Oyna yopilganda dastur soat yonida qoladi, shunda sayt ishlashda davom etadi.
import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron'

// Modul darajasida saqlanadi, aks holda belgi xotiradan o'chib ketadi
let tray: Tray | null = null
let quitting = false

/** Alohida rasm faylisiz: jigarrang kvadratda oq "N". */
function icon(): Electron.NativeImage {
  const size = 32
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = y >= 7 && y < 25 && x >= 8 && x < 24
      const letter = inside && (x < 12 || x >= 20 || Math.abs(x - 8 - (y - 7) * 12 / 17 - 2) < 2.5)
      pixels.set(letter ? [255, 255, 255, 255] : [0x2a, 0x4b, 0x8a, 255], (y * size + x) * 4) // BGRA
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size })
}

export function showWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

export function keepInTray(win: BrowserWindow, onHide: () => void): void {
  let told = false
  app.on('before-quit', () => { quitting = true })
  // Windows o'chirilayotganda oynani yashirib, tizimni to'xtatib qo'ymaslik kerak
  win.on('query-session-end', () => { quitting = true })
  tray = new Tray(icon())
  tray.setToolTip('NOVORA: Kassa va sayt ishlab turibdi')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Kassani ochish', click: () => showWindow(win) },
    { type: 'separator' },
    { label: "Chiqish (sayt ham o'chadi)", click: () => app.quit() }
  ]))
  tray.on('click', () => showWindow(win))
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    win.hide()
    onHide()
    if (!told) {
      told = true
      tray?.displayBalloon({ title: 'NOVORA ishlashda davom etmoqda', content: "Sayt ochiq qoladi. Butunlay yopish uchun shu belgidagi «Chiqish» ni bosing." })
    }
  })
}
