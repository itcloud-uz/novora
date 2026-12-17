import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

// sale_id bo'sh bo'lsa, qarz qo'lda kiritilgan (sotuvsiz)
const DEBT_COLUMNS = `
  id INTEGER PRIMARY KEY, sale_id INTEGER REFERENCES sales(id), first_name TEXT NOT NULL,
  last_name TEXT NOT NULL, phone TEXT NOT NULL, total INTEGER NOT NULL, advance INTEGER NOT NULL,
  due_date TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', user_id INTEGER`

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','cashier')), full_name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL CHECK (unit IN ('g','ml','dona')),
  qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0), stock_value INTEGER NOT NULL DEFAULT 0,
  min_qty INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL REFERENCES ingredients(id), qty INTEGER NOT NULL,
  total_cost INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL REFERENCES ingredients(id), qty INTEGER NOT NULL,
  value INTEGER NOT NULL, reason TEXT NOT NULL, ref_type TEXT NOT NULL, ref_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL,
  sale_type TEXT NOT NULL CHECK (sale_type IN ('dona','vazn')),
  prep_type TEXT NOT NULL CHECK (prep_type IN ('oldindan','buyurtmada')),
  recipe_yield INTEGER NOT NULL CHECK (recipe_yield > 0), archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS recipe_items (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id), qty INTEGER NOT NULL CHECK (qty > 0));
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL,
  remaining_qty INTEGER NOT NULL CHECK (remaining_qty >= 0), total_cost INTEGER NOT NULL,
  remaining_cost INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, customer_name TEXT NOT NULL, phone TEXT NOT NULL, total INTEGER NOT NULL,
  advance INTEGER NOT NULL, ready_date TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL, price INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY, total INTEGER NOT NULL, cost_total INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL,
  payment TEXT NOT NULL CHECK (payment IN ('naqd','karta','nasiya')), order_id INTEGER REFERENCES orders(id),
  user_id INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT, cancelled_by INTEGER);
CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), product_id INTEGER NOT NULL,
  name TEXT NOT NULL, sale_type TEXT NOT NULL, qty INTEGER NOT NULL, price INTEGER NOT NULL,
  total INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sale_item_batches (
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), batch_id INTEGER NOT NULL REFERENCES batches(id),
  qty INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS debts (${DEBT_COLUMNS});
CREATE TABLE IF NOT EXISTS sms_log (
  id INTEGER PRIMARY KEY, debt_id INTEGER NOT NULL REFERENCES debts(id), phone TEXT NOT NULL, text TEXT NOT NULL,
  user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS debt_payments (
  id INTEGER PRIMARY KEY, debt_id INTEGER NOT NULL REFERENCES debts(id), amount INTEGER NOT NULL,
  method TEXT NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, category TEXT NOT NULL, amount INTEGER NOT NULL, method TEXT NOT NULL,
  note TEXT NOT NULL, expense_date TEXT NOT NULL, user_id INTEGER NOT NULL, cancelled_at TEXT);
CREATE TABLE IF NOT EXISTS writeoffs (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ingredient_id INTEGER, product_id INTEGER, qty INTEGER NOT NULL,
  value INTEGER NOT NULL, reason TEXT NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cash_entries (
  id INTEGER PRIMARY KEY, direction TEXT NOT NULL CHECK (direction IN ('kirim','chiqim')),
  amount INTEGER NOT NULL, method TEXT NOT NULL, source TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  sale_id INTEGER, order_id INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS writeoff_batches (
  writeoff_id INTEGER NOT NULL REFERENCES writeoffs(id), batch_id INTEGER NOT NULL REFERENCES batches(id),
  qty INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, opened_at TEXT NOT NULL, opening_cash INTEGER NOT NULL,
  first_entry INTEGER NOT NULL, closed_at TEXT, closed_by INTEGER, last_entry INTEGER, counted INTEGER, expected INTEGER,
  note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS supplier_payments (
  id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), amount INTEGER NOT NULL,
  method TEXT NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT);
CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY, direction TEXT NOT NULL CHECK (direction IN ('berdik','oldik')), name TEXT NOT NULL,
  phone TEXT NOT NULL, amount INTEGER NOT NULL, method TEXT NOT NULL, note TEXT NOT NULL, due_date TEXT NOT NULL,
  user_id INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT);
CREATE TABLE IF NOT EXISTS loan_payments (
  id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id), amount INTEGER NOT NULL,
  method TEXT NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT);
CREATE TABLE IF NOT EXISTS cash_log (
  id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL, action TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL,
  user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS debtors (
  id INTEGER PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS debtor_ops (
  id INTEGER PRIMARY KEY, debtor_id INTEGER NOT NULL REFERENCES debtors(id),
  kind TEXT NOT NULL CHECK (kind IN ('berdik','oldik','tolov_kirim','tolov_chiqim')), amount INTEGER NOT NULL,
  method TEXT NOT NULL, note TEXT NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT);
CREATE TABLE IF NOT EXISTS debtor_items (
  id INTEGER PRIMARY KEY, op_id INTEGER NOT NULL REFERENCES debtor_ops(id), ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
  qty INTEGER NOT NULL, unit TEXT NOT NULL, price INTEGER NOT NULL, total INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, came_at TEXT NOT NULL, left_at TEXT);
`

export type DB = DatabaseSync

export function openDb(path: string): DB {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')
  db.exec(SCHEMA)
  migrateDebts(db)
  addColumn(db, 'debts', 'advance_method', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'phone', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'position', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'orders', 'user_id', 'INTEGER')
  addColumn(db, 'users', 'salary', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'users', 'recovery_hash', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'users', 'pin_hash', "TEXT NOT NULL DEFAULT ''")
  // Ish haqi turi: 'oylik', 'soat' (soatbay) yoki 'foiz' (savdodan). Stavka yozuvning o'ziga ham yoziladi, keyin o'zgarsa tarix siljimaydi
  addColumn(db, 'users', 'pay_type', "TEXT NOT NULL DEFAULT 'oylik'")
  addColumn(db, 'users', 'hour_rate', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'users', 'percent', 'REAL NOT NULL DEFAULT 0')
  addColumn(db, 'attendance', 'rate', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'sales', 'staff_percent', 'REAL NOT NULL DEFAULT 0')
  // Donabay: sotilgan har bir narsaga bir xil summa
  addColumn(db, 'users', 'item_rate', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'sales', 'staff_item', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'purchases', 'cancelled_at', 'TEXT')
  addColumn(db, 'cash_entries', 'purchase_id', 'INTEGER')
  addColumn(db, 'cash_entries', 'cancelled_at', 'TEXT')
  addColumn(db, 'purchases', 'supplier_id', 'INTEGER')
  addColumn(db, 'suppliers', 'last_name', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'suppliers', 'address', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'suppliers', 'products', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'cash_entries', 'category', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'cash_entries', 'supplier_id', 'INTEGER')
  // Qo'lda yozuv qaysi qarzga tegishli: 'debt' (mijoz), 'loan' (pul qarzi to'lovi), 'newloan' (shu yozuv bilan ochilgan qarz)
  addColumn(db, 'cash_entries', 'ref', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'cash_entries', 'ref_id', 'INTEGER')
  addColumn(db, 'cash_entries', 'payment_id', 'INTEGER')
  addColumn(db, 'cash_entries', 'party', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'debts', 'debtor_id', 'INTEGER')
  addColumn(db, 'writeoffs', 'cancelled_at', 'TEXT')
  addColumn(db, 'sales', 'discount', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'sales', 'card_amount', 'INTEGER NOT NULL DEFAULT 0')
  for (const c of ['note', 'ready_time', 'address', 'photo']) addColumn(db, 'orders', c, "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'products', 'shelf_days', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'products', 'image', 'TEXT')
  addColumn(db, 'sales', 'kind', "TEXT NOT NULL DEFAULT 'zal'")
  addColumn(db, 'sales', 'contact_phone', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'sales', 'address', "TEXT NOT NULL DEFAULT ''")
  addColumn(db, 'sales', 'delivery_fee', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(db, 'orders', 'cancelled_at', 'TEXT')
  addColumn(db, 'orders', 'cancelled_by', 'INTEGER')
  addColumn(db, 'expenses', 'employee_id', 'INTEGER')
  if (addColumn(db, 'purchases', 'method', "TEXT NOT NULL DEFAULT 'naqd'")) {
    // Eski xaridlarning to'lov turi kassa yozuvidan olinadi
    db.exec(`UPDATE purchases SET method = COALESCE((SELECT method FROM cash_entries c
      WHERE c.source = 'xarid' AND c.created_at = purchases.created_at AND c.amount = purchases.total_cost LIMIT 1), method)`)
  }
  return db
}

/** Oldingi versiyada yaratilgan bazaga yangi ustun qo'shadi. */
/** Eski bazada sale_id majburiy edi: jadval ma'lumoti bilan qayta yaratiladi. */
function migrateDebts(db: DB): void {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('debts') WHERE name = 'sale_id' AND \"notnull\" = 1").get()) return
  const columns = 'id, sale_id, first_name, last_name, phone, total, advance, due_date, status, created_at'
  db.exec('PRAGMA foreign_keys = OFF')
  try {
    tx(db, () => {
      db.exec(`CREATE TABLE debts_new (${DEBT_COLUMNS});
        INSERT INTO debts_new (${columns}) SELECT ${columns} FROM debts;
        DROP TABLE debts;
        ALTER TABLE debts_new RENAME TO debts;`)
    })
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
  }
}

function addColumn(db: DB, table: string, column: string, type: string): boolean {
  if (db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column)) return false
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  return true
}

export const all = <T>(db: DB, sql: string, ...p: SQLInputValue[]): T[] =>
  db.prepare(sql).all(...p).map((r) => ({ ...r })) as T[]

export const get = <T>(db: DB, sql: string, ...p: SQLInputValue[]): T | undefined => {
  const r = db.prepare(sql).get(...p)
  return r ? ({ ...r } as T) : undefined
}

export const run = (db: DB, sql: string, ...p: SQLInputValue[]): number =>
  Number(db.prepare(sql).run(...p).lastInsertRowid)

/** Bitta amal: yo hammasi saqlanadi, yo hech narsa. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** Mahalliy vaqt: 'YYYY-MM-DD HH:MM:SS' */
export function now(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export const today = () => now().slice(0, 10)

/** Formadan kelgan sana-soat ('YYYY-MM-DDTHH:MM'). Bo'sh bo'lsa hozirgi vaqt. */
export function readAt(value?: string): string {
  const time = now()
  const at = value ? value.replace('T', ' ') : time.slice(0, 16)
  check(/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(at), "Sana yoki soat noto'g'ri")
  check(at <= time.slice(0, 16), "Sana kelajakda bo'lishi mumkin emas")
  return at === time.slice(0, 16) ? time : `${at}:00`
}

export function check(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

export const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0
export const isAmount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
