import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { all, check, get, isAmount, run, today, tx, type DB } from '../db'
import type { PayType, Role, Settings, Staff, User, UserInput } from '../../shared/types'

function hash(password: string): string {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`
}

function verify(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':')
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 32), Buffer.from(key, 'hex'))
}

export const hasUsers = (db: DB) => !!get(db, 'SELECT 1 FROM users LIMIT 1')

export const listUsers = (db: DB) => all<User>(db, 'SELECT id, login, full_name, role, active, phone, position, salary, pay_type, hour_rate, percent, item_rate FROM users ORDER BY id')

/** Kirish oynasida tanlash uchun faol xodimlar. */
export function listStaff(db: DB, from: string, to: string): Staff[] {
  const sold = 'FROM sales s WHERE s.user_id = u.id AND s.cancelled_at IS NULL AND substr(s.created_at,1,10) BETWEEN ?1 AND ?2'
  const came = 'FROM attendance a WHERE a.user_id = u.id AND substr(a.came_at,1,10) BETWEEN ?1 AND ?2'
  return all<Staff>(db, `SELECT id, login, full_name, role, active, phone, position, salary, pay_type, hour_rate, percent, item_rate, pin_hash != '' AS has_pin,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status != 'bekor' AND substr(o.created_at,1,10) BETWEEN ?1 AND ?2) AS orders,
      (SELECT COUNT(*) ${sold}) AS sales,
      (SELECT COALESCE(SUM(total),0) ${sold}) AS revenue,
      (SELECT COUNT(DISTINCT substr(came_at,1,10)) ${came}) AS days,
      (SELECT COALESCE(SUM(CAST((julianday(left_at) - julianday(came_at)) * 1440 AS INTEGER)),0) ${came} AND left_at IS NOT NULL) AS minutes,
      (SELECT COALESCE(SUM(amount),0) FROM expenses e WHERE e.employee_id = u.id AND e.cancelled_at IS NULL
        AND e.expense_date BETWEEN ?1 AND ?2) AS paid,
      (SELECT COALESCE(SUM(expected - counted),0) FROM shifts h WHERE h.user_id = u.id AND h.closed_at IS NOT NULL
        AND substr(h.opened_at,1,10) BETWEEN ?1 AND ?2) AS shortage
    FROM users u ORDER BY active DESC, full_name`, from, to)
}

type Pay = { pay_type?: PayType; salary?: number; hour_rate?: number; percent?: number; item_rate?: number }

/** Ish haqi turi va qiymati. Soatbay va foizli faqat xodimda bo'ladi (Admin PIN bilan ishlamaydi). */
function payFields(u: Pay & { role: Role }): [PayType, number, number, number, number] {
  const type = u.role === 'cashier' ? u.pay_type ?? 'oylik' : 'oylik'
  check(type === 'oylik' || type === 'soat' || type === 'foiz' || type === 'dona', "Ish haqi turi noto'g'ri")
  check(type !== 'soat' || (isAmount(u.hour_rate ?? 0) && u.hour_rate! > 0), '1 soat narxini kiriting')
  check(type !== 'foiz' || (u.percent! > 0 && u.percent! <= 100), "Foiz 0 dan katta, 100 gacha bo'lsin")
  check(type !== 'dona' || (isAmount(u.item_rate ?? 0) && u.item_rate! > 0), '1 dona uchun summani kiriting')
  check(isAmount(u.salary ?? 0), "Oylik noto'g'ri")
  return [type, type === 'oylik' ? u.salary ?? 0 : 0, type === 'soat' ? u.hour_rate! : 0, type === 'foiz' ? u.percent! : 0, type === 'dona' ? u.item_rate! : 0]
}

export function updateUser(db: DB, id: number, u: { full_name: string; phone: string; position: string; role: Role } & Pay,
  selfId: number): void {
  check(u.full_name.trim(), 'Ismni kiriting')
  check(u.role === 'admin' || u.role === 'cashier', "Rol noto'g'ri")
  check(id !== selfId || u.role === 'admin', "O'zingizni Adminlikdan olib tashlay olmaysiz")
  const [type, salary, rate, percent, item] = payFields(u)
  run(db, 'UPDATE users SET full_name = ?, phone = ?, position = ?, role = ?, pay_type = ?, salary = ?, hour_rate = ?, percent = ?, item_rate = ? WHERE id = ?',
    u.full_name.trim(), u.phone.trim(), u.position.trim(), u.role, type, salary, rate, percent, item, id)
  // Hozir ishlayotgan xodimning bugungi vaqti ham yangi stavkada hisoblanadi
  run(db, 'UPDATE attendance SET rate = ? WHERE user_id = ? AND left_at IS NULL AND substr(came_at,1,10) = ?', rate, id, today())
  // PIN faqat xodimlar uchun: Admin kuchli parol bilan kiradi
  if (u.role === 'admin') run(db, "UPDATE users SET pin_hash = '' WHERE id = ?", id)
}

export function createUser(db: DB, u: UserInput): void {
  check(u.role === 'admin' || u.role === 'cashier', "Rol noto'g'ri")
  // PIN bilan ishlaydigan xodimga login va parol shart emas: tasodifiy qiymat qo'yiladi
  const byPin = u.role === 'cashier' && !!u.pin && !u.login
  const login = byPin ? `xodim-${randomBytes(4).toString('hex')}` : u.login.trim()
  const password = byPin ? randomBytes(16).toString('hex') : u.password
  check(login, 'Login kiriting')
  check(password.length >= 4, "Parol kamida 4 belgidan iborat bo'lsin")
  check(!get(db, 'SELECT 1 FROM users WHERE login = ?', login), 'Bu login band')
  const [type, salary, rate, percent, item] = payFields(u)
  tx(db, () => {
    const id = run(db, 'INSERT INTO users (login, password_hash, role, full_name, phone, position, pay_type, salary, hour_rate, percent, item_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      login, hash(password), u.role, u.full_name.trim() || login, u.phone?.trim() ?? '', u.position?.trim() ?? '', type, salary, rate, percent, item)
    if (u.pin) setPin(db, id, u.pin)
  })
}

const userByPin = (db: DB, pin: string) => all<{ id: number; pin_hash: string }>(db, "SELECT id, pin_hash FROM users WHERE pin_hash != ''")
  .find((r) => verify(pin, r.pin_hash))

/** Kassaga kirish PIN kodi. Har bir xodimda o'ziniki bo'ladi. */
export function setPin(db: DB, id: number, pin: string): void {
  check(/^\d{4}$/.test(pin), "PIN 4 ta raqamdan iborat bo'lsin")
  check(get(db, "SELECT 1 FROM users WHERE id = ? AND role = 'cashier'", id), "PIN faqat xodimga qo'yiladi")
  const owner = userByPin(db, pin)
  check(!owner || owner.id === id, "Bu PIN band, boshqasini tanlang")
  run(db, 'UPDATE users SET pin_hash = ? WHERE id = ?', hash(pin), id)
}

/** Oshxona paneliga faqat lavozimi «Oshxonachi» bo'lgan xodim kiradi. */
export const isCook = (u: Pick<User, 'position'>): boolean => u.position.trim().toLowerCase() === 'oshxonachi'

export function pinLogin(db: DB, pin: string): User {
  guard('pin:')
  const found = /^\d{4}$/.test(pin) ? userByPin(db, pin) : undefined
  const user = found && listUsers(db).find((u) => u.id === found.id && u.active && u.role === 'cashier')
  if (!user) failed('pin:')
  check(user, "PIN noto'g'ri")
  attempts.delete('pin:')
  return user
}

// Parolni ketma-ket taxmin qilishning oldini oladi
const attempts = new Map<string, { count: number; until: number }>()

function guard(key: string): void {
  const a = attempts.get(key)
  check(!a || a.until < Date.now(), "Juda ko'p urinish. Bir daqiqadan keyin qayta urinib ko'ring")
}

function failed(key: string): void {
  const count = (attempts.get(key)?.count ?? 0) + 1
  attempts.set(key, count >= 5 ? { count: 0, until: Date.now() + 60_000 } : { count, until: 0 })
}

/** Admin parolini unutsa ishlatadigan bir martalik kod. Faqat uning xeshi saqlanadi. */
export function createRecoveryCode(db: DB, userId: number): string {
  const code = randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g)!.join('-')
  run(db, 'UPDATE users SET recovery_hash = ? WHERE id = ?', hash(code), userId)
  return code
}

export function recover(db: DB, name: string, code: string, password: string): void {
  const key = `kod:${name.trim().toLowerCase()}`
  guard(key)
  const row = get<{ id: number; recovery_hash: string }>(db, "SELECT id, recovery_hash FROM users WHERE login = ? AND active = 1 AND role = 'admin'", name.trim())
  const ok = row?.recovery_hash && verify(code.trim().toUpperCase(), row.recovery_hash)
  if (!ok) failed(key)
  check(ok, "Login yoki tiklash kodi noto'g'ri")
  setPassword(db, row!.id, password)
  run(db, "UPDATE users SET recovery_hash = '' WHERE id = ?", row!.id)
  attempts.delete(name.trim().toLowerCase())
}

export function login(db: DB, name: string, password: string): User {
  const key = name.trim().toLowerCase()
  guard(key)
  const row = get<User & { password_hash: string }>(db, 'SELECT * FROM users WHERE login = ? AND active = 1', name.trim())
  const ok = row && verify(password, row.password_hash)
  if (!ok) failed(key)
  check(row && ok, "Login yoki parol noto'g'ri")
  const { password_hash: _, recovery_hash: __, pin_hash: ___, ...user } = row as typeof row & { recovery_hash: string; pin_hash: string }
  attempts.delete(key)
  return user
}

export function setPassword(db: DB, id: number, password: string): void {
  check(password.length >= 4, "Parol kamida 4 belgidan iborat bo'lsin")
  run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', hash(password), id)
}

export function setActive(db: DB, id: number, active: boolean, selfId: number): void {
  check(id !== selfId, "O'zingizni o'chira olmaysiz")
  run(db, 'UPDATE users SET active = ? WHERE id = ?', active ? 1 : 0, id)
}

const DEFAULTS: Settings = {
  shop_name: 'NOVORA', shop_info: 'Xaridingiz uchun rahmat!', printer: '', paper_width: '80', reminder_days: '3',
  backup_dir: '', telegram_token: '', telegram_chat: '', report_time: '21:00', lan: '0', max_discount: '10',
  sms_email: '', sms_password: '', sms_from: '4546',
  sms_text: "{dokon}: Hurmatli {ism}, {summa} qarzingiz bor. To'lov muddati: {muddat}. Rahmat!"
}

export function getSettings(db: DB): Settings {
  const rows = all<{ key: string; value: string }>(db, 'SELECT key, value FROM settings')
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, stored[k] ?? v])) as unknown as Settings
}

export const setValue = (db: DB, key: string, value: string) =>
  run(db, 'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)

export const getValue = (db: DB, key: string) => get<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', key)?.value ?? ''

export function saveSettings(db: DB, s: Settings): void {
  check(/^\d{2}:\d{2}$/.test(s.report_time), "Hisobot vaqti noto'g'ri")
  const discount = Number(s.max_discount)
  check(discount >= 0 && discount <= 100, "Chegirma 0 dan 100 foizgacha bo'lsin")
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) setValue(db, key, String(s[key] ?? DEFAULTS[key]).trim())
}
