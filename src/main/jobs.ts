// Fon ishlari: avtomatik zaxira nusxa va Telegram hisoboti.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { check, now, today, type DB } from './db'
import { getSettings, getValue, setValue } from './services/auth'
import { dailyReport } from './services/reports'

const KEEP = 30
const NAME = /^novora-\d{4}-\d{2}-\d{2}\.db$/

/** Kuniga bitta nusxa; force bo'lsa bugungisi yangilanadi. Eskilari o'chiriladi. */
export function autoBackup(db: DB, dir: string, force = false): void {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `novora-${today()}.db`)
  if (!force && existsSync(file)) return
  // Avval vaqtinchalik faylga: yozish uzilsa, oldingi nusxa buzilmaydi
  const temp = `${file}.tmp`
  rmSync(temp, { force: true })
  db.prepare('VACUUM INTO ?').run(temp)
  renameSync(temp, file)
  for (const old of readdirSync(dir).filter((f) => NAME.test(f)).sort().slice(0, -KEEP)) rmSync(join(dir, old), { force: true })
}

export function lastBackup(dir: string): string | null {
  if (!existsSync(dir)) return null
  const newest = readdirSync(dir).filter((f) => NAME.test(f)).sort().pop()
  return newest ? now(statSync(join(dir, newest)).mtime) : null
}

const API = process.env.NOVORA_TELEGRAM_API || 'https://api.telegram.org'

export async function sendReport(db: DB): Promise<void> {
  const s = getSettings(db)
  check(s.telegram_token && s.telegram_chat, 'Avval bot tokeni va chat ID kiritib, saqlang')
  let res: Response
  try {
    res = await fetch(`${API}/bot${s.telegram_token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: s.telegram_chat, text: dailyReport(db, s.shop_name) }),
      signal: AbortSignal.timeout(15_000)
    })
  } catch {
    // Asl xato matnida token bo'lishi mumkin, shuning uchun uni ko'rsatmaymiz
    throw new Error("Telegramga ulanib bo'lmadi. Internetni tekshiring")
  }
  check(res.ok, `Telegram rad etdi (${res.status}). Token va chat ID ni tekshiring`)
}

/** Belgilangan vaqtdan keyin kuniga bir marta yuboradi; xato bo'lsa keyingi daqiqada qayta urinadi. */
export async function reportTick(db: DB): Promise<void> {
  const s = getSettings(db)
  if (!s.telegram_token || !s.telegram_chat) return
  if (now().slice(11, 16) < s.report_time || getValue(db, 'last_report') === today()) return
  await sendReport(db)
  setValue(db, 'last_report', today())
}
