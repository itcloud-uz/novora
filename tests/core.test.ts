import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, today, type DB } from '../src/main/db'
import * as auth from '../src/main/services/auth'
import * as stock from '../src/main/services/stock'
import * as products from '../src/main/services/products'
import * as sales from '../src/main/services/sales'
import * as debts from '../src/main/services/debts'
import * as fin from '../src/main/services/finance'
import * as shifts from '../src/main/services/shifts'
import * as reports from '../src/main/services/reports'
import * as sms from '../src/main/services/sms'
import * as debtsSvc from '../src/main/services/debts'
import { createApi, type Host } from '../src/main/api'
import { lineTotal } from '../src/shared/units'

let db: DB
const U = 1
const ing = (name: string) => stock.listIngredients(db).find((i) => i.name === name)!
const prod = (name: string) => products.listProducts(db).find((p) => p.name === name)!
const debtor = { first_name: 'Ali', last_name: 'Valiyev', phone: '+998901234567', advance: 10000, advance_method: 'naqd' as const, due_date: today() }
const dash = () => fin.dashboard(db, today(), today())
const cash = () => fin.journal(db, today(), today(), 'day').balance
const sell = (name: string, qty: number) => sales.createSale(db, { lines: [{ productId: prod(name).id, qty }], payment: 'naqd' }, U)

beforeEach(() => {
  db = openDb(':memory:')
  auth.createUser(db, { login: 'admin', password: '1234', full_name: 'Admin', role: 'admin' })
  const buy = (name: string, qty: number, unit: 'kg' | 'litr' | 'dona', price: number) =>
    stock.addPurchase(db, { name, qty, unit, price, priceMode: 'unit', method: 'naqd' }, U)
  buy('un', 10, 'kg', 6000) // 60 000
  buy('shakar', 5, 'kg', 12000) // 60 000
  buy('tuxum', 40, 'dona', 1500) // 60 000
  buy('sut', 2, 'litr', 10000) // 20 000
  products.saveProduct(db, { name: 'san-sebastyan', price: 25000, sale_type: 'dona', prep_type: 'oldindan', recipe_yield: 1,
    items: [{ ingredient_id: ing('un').id, qty: 500 }, { ingredient_id: ing('shakar').id, qty: 200 }, { ingredient_id: ing('tuxum').id, qty: 4 }] })
  products.saveProduct(db, { name: 'kofe', price: 15000, sale_type: 'dona', prep_type: 'buyurtmada', recipe_yield: 1,
    items: [{ ingredient_id: ing('sut').id, qty: 200 }] })
})

describe('ombor', () => {
  it("kirim qoldiqqa qo'shiladi va pul chiqimi yoziladi", () => {
    stock.addPurchase(db, { name: 'Un', qty: 500, unit: 'g', price: 5000, priceMode: 'total', method: 'naqd' }, U)
    expect(ing('un')).toMatchObject({ qty: 10500, stock_value: 65000 })
    expect(cash()).toBe(-205000)
    expect(dash().expenses).toBe(0) // xarid foydadan alohida ayirilmaydi
  })
  it('kam qoldiqni belgilaydi', () => {
    stock.updateIngredient(db, ing('sut').id, 'sut', 5000)
    expect(ing('sut').status).toBe('low')
  })
  it("boshqa o'lchov birligini rad etadi", () => {
    expect(() => stock.addPurchase(db, { name: 'un', qty: 1, unit: 'dona', price: 1, priceMode: 'unit', method: 'naqd' }, U)).toThrow()
  })
})

describe('pishirish', () => {
  it('tannarx va foydani hisoblaydi', () => {
    expect(prod('san-sebastyan')).toMatchObject({ unit_cost: 11400, profit: 13600 })
  })
  it("xomashyoni ayiradi va tayyor qoldiqqa qo'shadi", () => {
    products.bake(db, prod('san-sebastyan').id, 3, U)
    expect(ing('un').qty).toBe(8500)
    expect(ing('tuxum').qty).toBe(28)
    expect(prod('san-sebastyan').stock).toBe(3)
  })
  it('yetmasa hech narsa saqlamaydi', () => {
    expect(() => products.bake(db, prod('san-sebastyan').id, 11, U)).toThrow(/tuxum: 4 dona yetmayapti/)
    expect(ing('un').qty).toBe(10000)
    expect(products.listBatches(db)).toHaveLength(0)
  })
  it("sotilmagan pishirish bekor qilinadi, sotilgani yo'q", () => {
    const id = prod('san-sebastyan').id
    products.bake(db, id, 2, U)
    products.cancelBatch(db, products.listBatches(db)[0].id, U)
    expect(ing('un')).toMatchObject({ qty: 10000, stock_value: 60000 })
    products.bake(db, id, 2, U)
    sell('san-sebastyan', 1)
    expect(() => products.cancelBatch(db, products.listBatches(db)[0].id, U)).toThrow()
  })
})

describe('kassa', () => {
  it('tayyor mahsulot qoldiqdan, kofe xomashyodan ayiriladi', () => {
    products.bake(db, prod('san-sebastyan').id, 2, U)
    sales.createSale(db, { lines: [{ productId: prod('san-sebastyan').id, qty: 1 }, { productId: prod('kofe').id, qty: 2 }], payment: 'karta' }, U)
    expect(ing('un').qty).toBe(9000) // qayta ayirilmadi
    expect(ing('sut').qty).toBe(1600)
    expect(prod('san-sebastyan').stock).toBe(1)
    expect(dash()).toMatchObject({ revenue: 55000, cost: 15400, profit: 39600 })
  })
  it("vazn bo'yicha narx", () => {
    expect(lineTotal(120000, 250, 'vazn')).toBe(30000)
  })
  it('qoldiq yetmasa sotmaydi', () => {
    expect(() => sell('san-sebastyan', 1)).toThrow(/tayyor qoldiq/)
    expect(() => sell('kofe', 11)).toThrow(/sut/)
    expect(dash().revenue).toBe(0)
  })
  it('bekor qilish qoldiq va pulni qaytaradi', () => {
    products.bake(db, prod('san-sebastyan').id, 1, U)
    const before = cash()
    const s = sales.createSale(db, { lines: [{ productId: prod('san-sebastyan').id, qty: 1 }, { productId: prod('kofe').id, qty: 1 }], payment: 'naqd' }, U)
    sales.cancelSale(db, s.id, U)
    expect(cash()).toBe(before)
    expect(prod('san-sebastyan').stock).toBe(1)
    expect(ing('sut').qty).toBe(2000)
    expect(dash().revenue).toBe(0)
    expect(() => sales.cancelSale(db, s.id, U)).toThrow()
  })
})

describe('qarz', () => {
  const credit = () => sales.createSale(db, { lines: [{ productId: prod('kofe').id, qty: 3 }], payment: 'nasiya', debt: debtor }, U)
  it("savdo to'liq, kassaga faqat avans", () => {
    const before = cash()
    credit()
    expect(dash()).toMatchObject({ revenue: 45000, debt: 35000 })
    expect(cash() - before).toBe(10000)
  })
  it("qisman va to'liq to'lash", () => {
    credit()
    const id = debts.listDebts(db)[0].id
    debts.payDebt(db, id, 15000, 'karta', U)
    expect(debts.listDebts(db)[0].remaining).toBe(20000)
    expect(() => debts.payDebt(db, id, 20001, 'naqd', U)).toThrow()
    debts.payDebt(db, id, 20000, 'naqd', U)
    expect(debts.listDebts(db)[0].status).toBe('yopilgan')
    expect(debts.debtPayments(db, id)).toHaveLength(2)
  })
  it("to'lovli qarz sotuvi bekor qilinsa, hamma pul qaytadi", () => {
    const before = cash()
    const s = credit()
    debts.payDebt(db, debts.listDebts(db)[0].id, 5000, 'karta', U)
    sales.cancelSale(db, s.id, U)
    expect(cash()).toBe(before)
    expect(dash().debt).toBe(0)
  })
})

describe('moliya', () => {
  const order = () => fin.createOrder(db, { customer_name: 'Vali', phone: '901112233', ready_date: today(), advance: 10000, method: 'naqd',
    lines: [{ productId: prod('kofe').id, qty: 2 }] }, U)
  it('zakaz topshirilganda sotuvga aylanadi', () => {
    const before = cash()
    order()
    expect(dash().revenue).toBe(0)
    fin.deliverOrder(db, fin.listOrders(db)[0].id, 'naqd', U)
    expect(cash() - before).toBe(30000)
    expect(dash().revenue).toBe(30000)
  })
  it('zakaz bekor qilinsa avans qaytadi', () => {
    const before = cash()
    order()
    fin.cancelOrder(db, fin.listOrders(db)[0].id)
    expect(cash()).toBe(before)
  })
  it('sof foyda = savdo - tannarx - rasxod', () => {
    products.bake(db, prod('san-sebastyan').id, 2, U)
    fin.addExpense(db, { category: 'ijara', amount: 1000, method: 'naqd', note: '', expense_date: today() }, U)
    fin.addWriteoff(db, { kind: 'tayyor', id: prod('san-sebastyan').id, qty: 1, reason: 'sotilmadi' }, U)
    fin.addWriteoff(db, { kind: 'xomashyo', id: ing('sut').id, qty: 100, reason: 'yaroqsiz' }, U)
    sell('san-sebastyan', 1)
    expect(dash()).toMatchObject({ revenue: 25000, cost: 11400, expenses: 1000 + 11400 + 1000, profit: 25000 - 11400 - 13400 })
  })
})

describe('xodimlar', () => {
  it('zakazni qabul qilgan xodim yoziladi va hisobi yuritiladi', () => {
    auth.createUser(db, { login: 'dilnoza', password: '1111', full_name: 'Dilnoza', role: 'cashier', position: 'Sotuvchi' })
    const id = auth.listUsers(db).find((u) => u.login === 'dilnoza')!.id
    fin.createOrder(db, { customer_name: 'Vali', phone: '901112233', ready_date: today(), advance: 0, method: 'naqd', lines: [{ productId: prod('kofe').id, qty: 1 }] }, id)
    expect(fin.listOrders(db)[0].user_name).toBe('Dilnoza')
    expect(auth.listStaff(db, today(), today()).find((s) => s.id === id)).toMatchObject({ orders: 1, sales: 0, revenue: 0 })
  })
  it("admin o'zini xodimga tushira olmaydi", () => {
    expect(() => auth.updateUser(db, U, { full_name: 'A', phone: '', position: '', role: 'cashier' }, U)).toThrow()
  })
})

describe('kirish', () => {
  it('parolni tekshiradi', () => {
    expect(auth.login(db, 'ADMIN', '1234').role).toBe('admin')
    expect(() => auth.login(db, 'admin', '0000')).toThrow()
  })
})

describe('yangi imkoniyatlar', () => {
  const kofe = (n: number) => [{ productId: prod('kofe').id, qty: n }]

  it("xato kirim bekor qilinadi, ishlatilgani yo'q", () => {
    const before = cash()
    stock.addPurchase(db, { name: 'un', qty: 100, unit: 'kg', price: 6000, priceMode: 'unit', method: 'karta' }, U)
    const pid = stock.movements(db, ing('un').id)[0].purchase_id!
    stock.cancelPurchase(db, pid, U)
    expect(ing('un')).toMatchObject({ qty: 10000, stock_value: 60000 })
    expect(cash()).toBe(before)
    expect(() => stock.cancelPurchase(db, pid, U)).toThrow()
    products.bake(db, prod('san-sebastyan').id, 1, U)
    expect(() => stock.cancelPurchase(db, 1, U)).toThrow(/ishlatilgan/)
  })

  it('hisobdan chiqarish bekor qilinadi', () => {
    products.bake(db, prod('san-sebastyan').id, 1, U)
    fin.addWriteoff(db, { kind: 'tayyor', id: prod('san-sebastyan').id, qty: 1, reason: 'sotilmadi' }, U)
    fin.addWriteoff(db, { kind: 'xomashyo', id: ing('sut').id, qty: 100, reason: 'yaroqsiz' }, U)
    for (const w of fin.listWriteoffs(db, today(), today())) fin.cancelWriteoff(db, w.id, U)
    expect(prod('san-sebastyan').stock).toBe(1)
    expect(ing('sut').qty).toBe(2000)
    expect(dash().expenses).toBe(0)
  })

  it("chegirma va aralash to'lov", () => {
    const before = cash()
    const s = sales.createSale(db, { lines: kofe(2), payment: 'aralash', card: 20000, discount: 3000 }, U, 10)
    expect(s).toMatchObject({ total: 27000, discount: 3000, payment: 'aralash', card_amount: 20000 })
    expect(cash() - before).toBe(27000)
    expect(() => sales.createSale(db, { lines: kofe(1), payment: 'naqd', discount: 1501 }, U, 10)).toThrow(/Chegirma/)
    sales.cancelSale(db, s.id, U)
    expect(cash()).toBe(before)
  })

  it('smena kamomadni ko\'rsatadi', () => {
    shifts.ensureShift(db, U)
    sales.createSale(db, { lines: kofe(1), payment: 'naqd' }, U)
    sales.createSale(db, { lines: kofe(1), payment: 'karta' }, U)
    expect(shifts.currentShift(db, false)).toMatchObject({ expected: null, sales: 2, revenue: 30000, cash: 15000, card: 15000, credit: 0 })
    expect(shifts.closeShift(db, 10000, '', U, false)).toMatchObject({ expected: 15000, counted: 10000 })
    expect(auth.listStaff(db, today(), today())[0].shortage).toBe(5000)
    expect(() => shifts.closeShift(db, 0, '', U, true)).toThrow()
  })

  it('muddat, xarid ro\'yxati va mijozlar', () => {
    const p = prod('san-sebastyan')
    products.saveProduct(db, { ...p, shelf_days: 1 })
    products.bake(db, p.id, 1, U)
    expect(reports.alerts(db).expiring[0]).toMatchObject({ name: 'san-sebastyan', expired: false })
    stock.updateIngredient(db, ing('sut').id, 'sut', 3000)
    expect(reports.shoppingList(db)).toMatchObject([{ name: 'sut', buy: 4000 }])
    sales.createSale(db, { lines: kofe(3), payment: 'nasiya', debt: debtor }, U)
    fin.createOrder(db, { customer_name: 'Ali', phone: '90 123-45-67', ready_date: today(), advance: 0, method: 'naqd', lines: kofe(1) }, U)
    expect(reports.customers(db)).toMatchObject([{ orders: 1, spent: 45000, debt: 35000 }])
    expect(reports.dailyReport(db, 'N')).toContain('Savdo: 45 000')
  })

  it('tiklash kodi parolni almashtiradi', () => {
    const code = auth.createRecoveryCode(db, U)
    expect(() => auth.recover(db, 'admin', 'XXXX', 'yangi')).toThrow()
    auth.recover(db, 'admin', code.toLowerCase(), 'yangi')
    expect(auth.login(db, 'admin', 'yangi')).not.toHaveProperty('recovery_hash')
    expect(() => auth.recover(db, 'admin', code, 'boshqa')).toThrow()
  })

  it("ketma-ket xato parol vaqtincha to'xtatiladi", () => {
    auth.createUser(db, { login: 'x', password: '1111', full_name: 'X', role: 'cashier' })
    for (let i = 0; i < 5; i++) expect(() => auth.login(db, 'x', '0000')).toThrow(/noto'g'ri/)
    expect(() => auth.login(db, 'x', '1111')).toThrow(/urinish/)
  })
})

describe('telefondan kirish cheklovi', () => {
  it("sozlama, tiklash va birinchi sozlash faqat asosiy kompyuterda", async () => {
    const call = createApi({ db: () => db } as Host)
    const phone = { user: null, remote: true }
    await expect(call(phone, 'auth.setup', [{}])).rejects.toThrow(/asosiy kompyuter/)
    await expect(call(phone, 'auth.recover', ['admin', 'x', 'yyyy'])).rejects.toThrow(/asosiy kompyuter/)
    await expect(call(phone, 'auth.pin', ['1111'])).rejects.toThrow(/Kassa dasturida/)
    const admin = { user: auth.listUsers(db)[0], remote: true }
    await expect(call(admin, 'settings.save', [{}])).rejects.toThrow(/asosiy kompyuter/)
    await expect(call(admin, 'recovery.create', [])).rejects.toThrow(/asosiy kompyuter/)
  })
})

describe("qo'lda qarz va SMS", () => {
  const manual = { first_name: 'Anvar', last_name: '', phone: '90 111 22 33', amount: 50000, due_date: today(), note: 'eski qarz' }

  it("qarz savdoga va kassaga ta'sir qilmaydi, to'lanadi va bekor qilinadi", () => {
    const before = cash()
    debtsSvc.addDebt(db, manual, U)
    const d = debtsSvc.listDebts(db)[0]
    expect(d).toMatchObject({ sale_id: null, remaining: 50000, items: 'eski qarz' })
    expect(cash()).toBe(before)
    expect(dash()).toMatchObject({ revenue: 0, debt: 50000 })
    debtsSvc.payDebt(db, d.id, 20000, 'naqd', U)
    expect(cash() - before).toBe(20000)
    expect(() => debtsSvc.cancelDebt(db, d.id)).toThrow()
    debtsSvc.addDebt(db, manual, U)
    debtsSvc.cancelDebt(db, debtsSvc.listDebts(db).find((x) => x.paid === 0)!.id)
    expect(dash().debt).toBe(30000)
    expect(reports.customers(db)[0]).toMatchObject({ debt: 30000, spent: 0 })
  })

  it("boshlang'ich to'lov kassaga kiradi, bekor qilinsa qaytadi", () => {
    const before = cash()
    debtsSvc.addDebt(db, { ...manual, advance: 20000, advance_method: 'karta' }, U)
    const d = debtsSvc.listDebts(db)[0]
    expect(d).toMatchObject({ total: 50000, advance: 20000, remaining: 30000 })
    expect(cash() - before).toBe(20000)
    debtsSvc.cancelDebt(db, d.id)
    expect(cash()).toBe(before)
    expect(() => debtsSvc.addDebt(db, { ...manual, advance: 50000, advance_method: 'naqd' }, U)).toThrow(/kam/)
  })

  it('SMS matni va raqami', () => {
    debtsSvc.addDebt(db, manual, U)
    const p = sms.smsPreview(db, debtsSvc.listDebts(db)[0].id)
    expect(p).toMatchObject({ phone: '998901112233', configured: false })
    expect(p.text).toContain("Hurmatli Anvar, 50 000 so'm")
    expect(sms.smsPhone('+998 90 111 22 33')).toBe('998901112233')
    expect(sms.smsPhone('12345')).toBe('')
  })

  it("eski qarz jadvali ma'lumoti saqlanib yangilanadi", () => {
    const file = join(tmpdir(), `novora-mig-${process.pid}.db`)
    rmSync(file, { force: true })
    const old = new DatabaseSync(file)
    old.exec(`CREATE TABLE sales (id INTEGER PRIMARY KEY, total INTEGER, user_id INTEGER, created_at TEXT, cancelled_at TEXT, order_id INTEGER, paid INTEGER, payment TEXT, cost_total INTEGER, cancelled_by INTEGER);
      INSERT INTO sales (id) VALUES (7);
      CREATE TABLE debts (id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), first_name TEXT NOT NULL,
        last_name TEXT NOT NULL, phone TEXT NOT NULL, total INTEGER NOT NULL, advance INTEGER NOT NULL,
        due_date TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
      INSERT INTO debts VALUES (3,7,'A','B','901112233',100,10,'2026-01-01','ochiq','2026-01-01 10:00:00');`)
    old.close()
    const migrated = openDb(file)
    expect(debtsSvc.listDebts(migrated)[0]).toMatchObject({ id: 3, sale_id: 7, total: 100, note: '' })
    debtsSvc.addDebt(migrated, manual, 1)
    expect(debtsSvc.listDebts(migrated)).toHaveLength(2)
    migrated.close()
    rmSync(file, { force: true })
  })
})

describe('PIN va avtomatik smena', () => {
  const add = (full_name: string, pin: string) => auth.createUser(db, { login: '', password: '', full_name, role: 'cashier', pin })

  it('PIN har xodimda alohida va faqat xodimga', () => {
    add('Ali', '1111')
    expect(() => add('Vali', '1111')).toThrow(/band/)
    expect(auth.listUsers(db)).toHaveLength(2)
    expect(auth.pinLogin(db, '1111')).toMatchObject({ full_name: 'Ali', role: 'cashier' })
    expect(auth.pinLogin(db, '1111')).not.toHaveProperty('pin_hash')
    expect(() => auth.setPin(db, U, '2222')).toThrow(/xodimga/)
    expect(() => auth.pinLogin(db, '9999')).toThrow(/noto'g'ri/)
  })

  it("kirganda smena ochiladi, tugatilmasa ham savdo ko'rinadi", async () => {
    add('Ali', '1111')
    add('Vali', '2222')
    const call = createApi({ db: () => db } as Host)
    const desk = { user: null, desktop: true }
    await call(desk, 'auth.pin', ['1111'])
    await call(desk, 'auth.pin', ['1111'])
    expect(shifts.listShifts(db)).toHaveLength(1)
    await call(desk, 'pos.sell', [{ lines: [{ productId: prod('kofe').id, qty: 2 }], payment: 'naqd' }])
    // Ikkinchi xodim kirdi: birinchisining smenasi sanalmagan holda yopiladi
    await call(desk, 'auth.pin', ['2222'])
    const [second, first] = shifts.listShifts(db)
    expect(first).toMatchObject({ user_name: 'Ali', counted: null, sales: 1, revenue: 30000 })
    expect(second).toMatchObject({ user_name: 'Vali', closed_at: null, opening_cash: 30000, sales: 0 })
    await call(desk, 'work.end', [29000])
    // Qo'lda yuborilgan summa qabul qilinmaydi
    expect(shifts.listShifts(db)[0]).toMatchObject({ counted: null, expected: 30000 })
    expect(reports.listAttendance(db, today(), today()).filter((a) => a.left_at)).toHaveLength(1)
  })
})
