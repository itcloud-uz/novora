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
import * as money from '../src/main/services/money'
import * as people from '../src/main/services/debtors'
import * as debtsSvc from '../src/main/services/debts'
import { payroll } from '../src/main/services/payroll'
import { createApi, type Host } from '../src/main/api'
import { photoSlug } from '../src/shared/photoSlug'
import { productEmoji } from '../src/shared/emoji'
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
  it("ta'minotchidan nasiya mahsulotlar qarz tarkibida ko'rinadi, to'lov eskisini yopadi", () => {
    money.saveSupplier(db, { name: 'Sasa', phone: '', note: '' })
    const supplier_id = money.listSuppliers(db)[0].id
    const take = (name: string, price: number) =>
      stock.addPurchase(db, { name, qty: 1, unit: 'kg', price, priceMode: 'unit', method: 'nasiya', supplier_id }, U)
    take('un', 7000)
    take('shakar', 12000)
    expect(money.listSuppliers(db)[0].owed.map((p) => p.name)).toEqual(['shakar', 'un'])
    money.paySupplier(db, supplier_id, 7000, 'naqd', U)
    expect(money.listSuppliers(db)[0].owed.map((p) => p.name)).toEqual(['shakar'])
  })

  it("kirim qoldiqqa qo'shiladi va pul chiqimi yoziladi", () => {
    stock.addPurchase(db, { name: 'Un', qty: 500, unit: 'g', price: 5000, priceMode: 'total', method: 'naqd' }, U)
    expect(ing('un')).toMatchObject({ qty: 10500, stock_value: 65000 })
    expect(cash()).toBe(-205000)
    expect(dash().expenses).toBe(0) // xarid foydadan alohida ayirilmaydi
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
    fin.cancelOrder(db, fin.listOrders(db)[0].id, U)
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

  it('xato kirim tahrirlanadi: qoldiq, qiymat va pul moslanadi', () => {
    // 1-kirim: omborda faqat shu un bor, bir qismi pishirishga ketgan
    products.bake(db, prod('san-sebastyan').id, 1, U)
    expect(() => stock.updatePurchase(db, 1, 0.001, 'kg', 6000)).toThrow(/ishlatilgan/)
    const before = cash()
    const start = ing('un')
    stock.addPurchase(db, { name: 'un', qty: 100, unit: 'kg', price: 6000, priceMode: 'unit', method: 'naqd' }, U)
    const pid = stock.movements(db, ing('un').id)[0].purchase_id!
    stock.updatePurchase(db, pid, 10, 'kg', 7000)
    expect(ing('un')).toMatchObject({ qty: start.qty + 10000, stock_value: start.stock_value + 70000 })
    expect(stock.movements(db, ing('un').id)[0]).toMatchObject({ qty: 10000, value: 70000 })
    expect(cash()).toBe(before - 70000)
    expect(() => stock.updatePurchase(db, pid, 0, 'kg', 6000)).toThrow()
  })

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

  it('sotuv turi: zal va yetkazish (haq jamiga qo\'shiladi)', () => {
    const before = cash()
    const zal = sales.createSale(db, { lines: kofe(1), payment: 'naqd' }, U)
    expect(zal).toMatchObject({ kind: 'zal', phone: '', address: '', delivery_fee: 0, total: 15000 })
    const del = sales.createSale(db, { lines: kofe(1), payment: 'karta', kind: 'yetkazish', phone: '+998901112233', address: 'Navoiy 5', fee: 8000, discount: 1000 }, U, 10)
    expect(del).toMatchObject({ kind: 'yetkazish', address: 'Navoiy 5', delivery_fee: 8000, total: 22000, discount: 1000 })
    expect(cash() - before).toBe(15000 + 22000)
    expect(() => sales.createSale(db, { lines: kofe(1), payment: 'naqd', kind: 'yetkazish', phone: '12', address: 'x' }, U)).toThrow(/telefon/)
    expect(() => sales.createSale(db, { lines: kofe(1), payment: 'naqd', kind: 'yetkazish', phone: '+998901112233', address: ' ' }, U)).toThrow(/manzil/)
    expect(() => sales.createSale(db, { lines: kofe(1), payment: 'naqd', kind: 'x' as never }, U)).toThrow(/turi/)
    expect(sales.listSales(db, today()).map((s) => s.kind).sort()).toEqual(['yetkazish', 'zal'])
    sales.cancelSale(db, del.id, U)
    expect(cash() - before).toBe(15000)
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

  it('xarid ro\'yxati haftalik sarfdan hisoblanadi', () => {
    sell('kofe', 6) // 1200 ml sarflandi, 800 ml qoldi
    expect(reports.shoppingList(db)).toMatchObject([{ name: 'sut', buy: 400 }])
  })

  it('muddat va mijozlar', () => {
    const p = prod('san-sebastyan')
    products.saveProduct(db, { ...p, shelf_days: 1 })
    products.bake(db, p.id, 1, U)
    expect(reports.alerts(db).expiring[0]).toMatchObject({ name: 'san-sebastyan', expired: false })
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

describe("ta'minotchi, pul qarzi va kirim-chiqim", () => {
  it("nasiyaga kirim kassaga tegmaydi, to'lov qarzni kamaytiradi", () => {
    money.saveSupplier(db, { name: 'Anvar aka', phone: '', note: '' })
    const id = money.listSuppliers(db)[0].id
    const before = cash()
    expect(() => stock.addPurchase(db, { name: 'un', qty: 1, unit: 'kg', price: 6000, priceMode: 'unit', method: 'nasiya' }, U)).toThrow()
    stock.addPurchase(db, { name: 'un', qty: 10, unit: 'kg', price: 7000, priceMode: 'unit', method: 'nasiya', supplier_id: id }, U)
    const pid = stock.movements(db, ing('un').id)[0].purchase_id!
    stock.updatePurchase(db, pid, 10, 'kg', 8000)
    expect(cash()).toBe(before)
    expect(money.listSuppliers(db)[0]).toMatchObject({ bought: 80000, debt: 80000 })
    expect(() => money.paySupplier(db, id, 90000, 'naqd', U)).toThrow()
    money.paySupplier(db, id, 30000, 'naqd', U)
    expect(cash()).toBe(before - 30000)
    expect(money.listSuppliers(db)[0].debt).toBe(50000)
    expect(() => money.archiveSupplier(db, id)).toThrow()
    money.cancelSupplierPayment(db, money.supplierHistory(db, id).payments[0].id)
    expect(cash()).toBe(before)
    stock.cancelPurchase(db, pid, U)
    expect(cash()).toBe(before)
    expect(money.listSuppliers(db)[0].debt).toBe(0)
  })

  it("pul qarzi berish va olish kassaga yoziladi", () => {
    const before = cash()
    const loan = { name: 'Vali', phone: '', amount: 100000, method: 'naqd' as const, note: '', due_date: '' }
    money.addLoan(db, { ...loan, direction: 'berdik' }, U)
    expect(cash()).toBe(before - 100000)
    const id = money.listLoans(db)[0].id
    money.payLoan(db, id, 40000, 'naqd', U)
    expect(money.listLoans(db)[0]).toMatchObject({ paid: 40000, remaining: 60000 })
    expect(() => money.cancelLoan(db, id)).toThrow()
    expect(() => money.payLoan(db, id, 70000, 'naqd', U)).toThrow()
    money.cancelLoanPayment(db, money.loanPayments(db, id)[0].id)
    money.cancelLoan(db, id)
    expect(cash()).toBe(before)
    money.addLoan(db, { ...loan, direction: 'oldik' }, U)
    expect(cash()).toBe(before + 100000)
  })

  it('umumiy holat: kassa, karta, qarzlar va balans', () => {
    money.saveSupplier(db, { name: 'Anvar aka', phone: '', note: '' })
    const id = money.listSuppliers(db)[0].id
    const before = money.summary(db)
    stock.addPurchase(db, { name: 'un', qty: 10, unit: 'kg', price: 7000, priceMode: 'unit', method: 'nasiya', supplier_id: id }, U)
    money.addLoan(db, { direction: 'oldik', name: 'Bank', phone: '', amount: 100000, method: 'karta', note: '', due_date: '' }, U)
    money.addLoan(db, { direction: 'berdik', name: 'Vali', phone: '', amount: 30000, method: 'naqd', note: '', due_date: '' }, U)
    const after = money.summary(db)
    expect(after).toMatchObject({ supplierDebt: 70000, loansTaken: 100000, loansGiven: 30000 })
    expect(after.card).toBe(before.card + 100000)
    expect(after.cash).toBe(before.cash - 30000)
    // Tovar qarzi balansni kamaytiradi; pul qarzi olish yoki berish o'zgartirmaydi
    expect(after.balance).toBe(before.balance - 70000)
  })

  it("kategoriya, sana va tahrirlash: ta'minotchi qarzi va foyda moslanadi", () => {
    money.saveSupplier(db, { name: 'Anvar aka', phone: '', note: '' })
    const id = money.listSuppliers(db)[0].id
    const before = cash()
    const base = { method: 'naqd' as const, note: '', category: 'taminotchi' as const, supplier_id: id }
    expect(() => money.addCash(db, { ...base, direction: 'kirim', amount: 100, supplier_id: null }, U)).toThrow()
    expect(() => money.addCash(db, { ...base, direction: 'kirim', amount: 100, at: '2999-01-01T10:00' }, U)).toThrow(/kelajakda/)
    money.addCash(db, { ...base, direction: 'kirim', amount: 100000, at: '2020-03-05T09:30' }, U)
    money.addCash(db, { ...base, direction: 'chiqim', amount: 40000 }, U)
    expect(money.listSuppliers(db)[0]).toMatchObject({ received: 100000, given: 40000, debt: 60000 })
    const old = () => fin.journal(db, '2020-03-05', '2020-03-05', 'day').entries
    expect(old()[0]).toMatchObject({ created_at: '2020-03-05 09:30:00', supplier_name: 'Anvar aka' })
    money.updateCash(db, old()[0].id, { ...base, direction: 'kirim', amount: 70000, method: 'karta', at: '2020-03-05T09:30' }, U)
    expect(old()[0]).toMatchObject({ amount: 70000, method: 'karta' })
    expect(money.listSuppliers(db)[0].debt).toBe(30000)
    expect(cash()).toBe(before + 30000)
    expect(old()[0]).toMatchObject({ edits: 1, user_name: 'Admin', account_balance: 70000 })
    const history = money.cashHistory(db, old()[0].id)
    expect(history.map((h) => h.action)).toEqual(['qoshildi', 'tahrirlandi'])
    expect(history[1].before).toContain("100 000 so'm")
    expect(history[1].after).toContain("70 000 so'm")
    const expenses = () => fin.dashboard(db, today(), today()).expenses
    const was = expenses()
    money.addCash(db, { direction: 'chiqim', amount: 25000, method: 'naqd', note: '', category: 'ijara' }, U)
    expect(expenses()).toBe(was + 25000)
  })

  it('qarzdorlar turi: qarz kamayadi, tahrirlanadi va bekor qilinganda tiklanadi', () => {
    debts.addDebt(db, { first_name: 'Ali', last_name: '', phone: '901234567', amount: 100000, due_date: today(), note: '' }, U)
    const did = debts.listDebts(db)[0].id
    const debt = () => debts.listDebts(db).find((d) => d.id === did)!
    const before = cash()
    const base = { direction: 'kirim' as const, method: 'naqd' as const, note: '', category: 'qarzdor' as const, debtor: `debt:${did}` }
    expect(() => money.addCash(db, { ...base, amount: 200000 }, U)).toThrow(/katta/)
    expect(cash()).toBe(before)
    money.addCash(db, { ...base, amount: 100000 }, U)
    expect(debt()).toMatchObject({ remaining: 0, status: 'yopilgan' })
    const entry = () => fin.journal(db, today(), today(), 'day').entries.find((e) => e.category === 'qarzdor' && !e.cancelled_at)!
    money.updateCash(db, entry().id, { ...base, amount: 40000 }, U)
    expect(debt()).toMatchObject({ remaining: 60000, status: 'ochiq' })
    expect(entry().party).toBe('Ali')
    money.cancelCash(db, entry().id, U)
    expect(debt()).toMatchObject({ remaining: 100000, status: 'ochiq' })
    expect(cash()).toBe(before)

    // Yangi qarz berish va uni qaytarib olish
    money.addCash(db, { direction: 'chiqim', amount: 50000, method: 'naqd', note: '', category: 'qarzdor', debtor: 'new', debtor_name: 'Vali' }, U)
    const loan = () => money.listLoans(db)[0]
    expect(loan()).toMatchObject({ direction: 'berdik', name: 'Vali', remaining: 50000 })
    const newEntry = entry().id
    expect(() => money.cancelLoan(db, loan().id)).toThrow(/Kirim-chiqim/)
    money.addCash(db, { direction: 'kirim', amount: 20000, method: 'naqd', note: '', category: 'qarzdor', debtor: `loan:${loan().id}` }, U)
    expect(loan().remaining).toBe(30000)
    expect(() => money.cancelCash(db, newEntry, U)).toThrow(/to'lov/)
    expect(() => money.cancelLoanPayment(db, money.loanPayments(db, loan().id)[0].id)).toThrow(/Kirim-chiqim/)
    expect(cash()).toBe(before - 30000)
  })

  it("qo'lda kirim-chiqim qo'shiladi va faqat shunisi bekor qilinadi", () => {
    const before = cash()
    expect(() => money.addCash(db, { direction: 'kirim', amount: 5000, method: 'naqd', note: ' ' }, U)).toThrow()
    money.addCash(db, { direction: 'chiqim', amount: 5000, method: 'naqd', note: 'egasi oldi' }, U)
    expect(cash()).toBe(before - 5000)
    const entries = () => fin.journal(db, today(), today(), 'day').entries
    const id = entries().find((e) => e.source === 'qolda')!.id
    money.cancelCash(db, id, U)
    expect(cash()).toBe(before)
    expect(() => money.cancelCash(db, id, U)).toThrow()
    expect(() => money.cancelCash(db, entries().find((e) => e.source === 'xarid')!.id, U)).toThrow()
  })
})

describe('qarzdorlar (mahsulot qarzi)', () => {
  const add = () => people.saveDebtor(db, { first_name: 'Karim', last_name: 'aka', phone: '+998 90 555 44 33', address: 'Chilonzor', note: '' })
  const one = (id: number) => people.listDebtors(db).find((d) => d.id === id)!

  it("berilgan va olingan mahsulot ombor va qarzni o'zgartiradi, tahrirlanadi va bekor qilinadi", () => {
    const id = add()
    const before = cash()
    const un = ing('un')
    const give = { debtor_id: id, kind: 'berdik' as const, note: '', items: [{ name: 'un', qty: 2, unit: 'kg' as const, price: 8000 }] }
    expect(() => people.addOp(db, { ...give, items: [{ name: 'un', qty: 100, unit: 'kg', price: 1 }] }, U)).toThrow(/yetarli emas/)
    people.addOp(db, give, U)
    expect(ing('un').qty).toBe(un.qty - 2000)
    expect(one(id)).toMatchObject({ they_owe: 16000, we_owe: 0, address: 'Chilonzor' })
    const op = () => people.detail(db, id).ops[0]
    people.updateOp(db, op().id, { ...give, items: [{ name: 'un', qty: 3, unit: 'kg', price: 8000 }] }, U)
    people.updateOp(db, op().id, { ...give, items: [{ name: 'un', qty: 1000, unit: 'g', price: 8 }] }, U)
    expect(ing('un').qty).toBe(un.qty - 1000)
    expect(one(id).they_owe).toBe(8000)
    people.cancelOp(db, op().id, U)
    expect(ing('un')).toMatchObject({ qty: un.qty, stock_value: un.stock_value })
    expect(cash()).toBe(before)

    // Biz oldik: omborda yangi mahsulot paydo bo'ladi, to'lov kassadan chiqadi
    people.addOp(db, { debtor_id: id, kind: 'oldik', note: '', items: [{ name: 'asal', qty: 1.5, unit: 'litr', price: 60000 }] }, U)
    expect(ing('asal')).toMatchObject({ unit: 'ml', qty: 1500 })
    expect(one(id).we_owe).toBe(90000)
    people.pay(db, id, 'chiqim', 40000, 'naqd', U)
    expect(cash()).toBe(before - 40000)
    expect(one(id).we_owe).toBe(50000)
    const goods = people.detail(db, id).ops.find((o) => o.kind === 'oldik')!
    expect(() => people.cancelOp(db, goods.id, U)).toThrow(/to'lov/)
    expect(() => people.archiveDebtor(db, id)).toThrow()
    people.cancelOp(db, people.detail(db, id).ops.find((o) => o.kind === 'tolov_chiqim')!.id, U)
    people.cancelOp(db, goods.id, U)
    expect(cash()).toBe(before)
    expect(one(id).we_owe).toBe(0)
  })

  it("Kassadagi qarz telefon bo'yicha bog'lanadi; Kirim-chiqimdan to'lov qabul qilinadi", () => {
    const id = add()
    debts.addDebt(db, { first_name: 'Karim', last_name: '', phone: '905554433', amount: 30000, due_date: today(), note: '' }, U)
    expect(one(id)).toMatchObject({ sales_debt: 30000, they_owe: 30000 })
    expect(people.listDebtors(db)).toHaveLength(1)
    people.saveDebtor(db, { id, first_name: 'Karimjon', last_name: '', phone: '905554433', address: '', note: '' })
    expect(debts.listDebts(db)[0].first_name).toBe('Karimjon')

    people.addOp(db, { debtor_id: id, kind: 'berdik', note: '', items: [{ name: 'shakar', qty: 1, unit: 'kg', price: 14000 }] }, U)
    const before = cash()
    money.addCash(db, { direction: 'kirim', amount: 10000, method: 'naqd', note: '', category: 'qarzdor', debtor: `person:${id}` }, U)
    expect(one(id).goods_given).toBe(4000)
    const payment = people.detail(db, id).ops.find((o) => o.kind === 'tolov_kirim')!
    expect(() => people.cancelOp(db, payment.id, U)).toThrow(/Kirim-chiqim/)
    money.cancelCash(db, fin.journal(db, today(), today(), 'day').entries.find((e) => e.ref === 'person')!.id, U)
    expect(one(id).goods_given).toBe(14000)
    expect(cash()).toBe(before)
  })
})

describe('oshxona paneli', () => {
  const order = () => fin.createOrder(db, { customer_name: 'Vali', phone: '901112233', ready_date: today(), ready_time: '14:30', advance: 0, method: 'naqd',
    lines: [{ productId: prod('kofe').id, qty: 2 }] }, U)

  it('holatlar: yangi, tayyorlanmoqda, tayyor, topshirildi (narxsiz ro\'yxat)', () => {
    order()
    const [o] = fin.kitchenOrders(db)
    expect(o).toMatchObject({ status: 'yangi', ready_time: '14:30', items: [{ name: 'kofe', qty: 2 }] })
    expect(o).not.toHaveProperty('phone')
    expect(o).not.toHaveProperty('total')
    fin.startOrder(db, o.id)
    fin.readyOrder(db, o.id)
    expect(fin.kitchenOrders(db)[0].status).toBe('tayyor')
    fin.reopenOrder(db, o.id)
    expect(fin.kitchenOrders(db)[0].status).toBe('tayyorlanmoqda')
    expect(() => fin.reopenOrder(db, o.id)).toThrow(/tayyor holatda emas/)
    fin.readyOrder(db, o.id)
    // Tayyor zakazni kassada to'lab topshirish mumkin
    fin.deliverOrder(db, o.id, 'naqd', U)
    expect(fin.kitchenOrders(db)).toHaveLength(0)
  })

  it('atmen qilingan buyurtma kassadagi ro\'yxatda ko\'rinadi', async () => {
    auth.createUser(db, { login: '', password: '', full_name: 'Aziz', role: 'cashier', pin: '4321' })
    const call = createApi({ db: () => db } as Host)
    const desk = { user: null, desktop: true }
    await call(desk, 'auth.pin', ['4321'])
    order()
    const [o] = fin.kitchenOrders(db)
    expect(await call(desk, 'pos.cancelledOrders', [today()])).toHaveLength(0)
    await call(desk, 'orders.cancel', [o.id])
    const [c] = (await call(desk, 'pos.cancelledOrders', [today()])) as { id: number; total: number; user_name: string; items: { name: string; qty: number }[] }[]
    expect(c).toMatchObject({ id: o.id, total: 30000, user_name: 'Aziz', items: [{ name: 'kofe', qty: 2 }] })
    // Admin saytidagi sotuvlar ro'yxati uchun davr bo'yicha
    const admin = { user: auth.listUsers(db)[0] }
    expect(await call(admin, 'sales.cancelledOrders', [today(), today()])).toHaveLength(1)
    await expect(call(desk, 'sales.cancelledOrders', [today(), today()])).rejects.toThrow()
    expect(fin.kitchenOrders(db)).toHaveLength(0)
  })

  it('oshxona: omborda yetmasa buyurtmada ogohlantirish chiqadi', () => {
    const san = prod('san-sebastyan')
    expect(san.stock).toBe(0)
    fin.createOrder(db, { customer_name: 'Vali', phone: '901112233', ready_date: today(), advance: 0, method: 'naqd', lines: [{ productId: san.id, qty: 1 }] }, U)
    const [o] = fin.kitchenOrders(db)
    expect(o.shortage).toHaveLength(1)
    expect(o.shortage[0]).toMatch(/san-sebastyan: tayyor qoldiq/)
    products.bake(db, san.id, 1, U)
    expect(fin.kitchenOrders(db)[0].shortage).toEqual([])
  })

  it('oshxona: pishiriladigan mahsulotlar narxsiz, pishirildi qoldiqqa qo\'shiladi', async () => {
    auth.createUser(db, { login: '', password: '', full_name: 'Aziz', role: 'cashier', pin: '4321', position: 'Oshxonachi' })
    auth.setValue(db, 'kitchen_on', '1')
    const call = createApi({ db: () => db } as Host)
    const kitchen = { user: null, kitchen: true }
    await call(kitchen, 'kitchen.pin', ['4321'])
    const list = (await call(kitchen, 'kitchen.products', [])) as { id: number; name: string }[]
    expect(list.map((p) => p.name)).toContain('san-sebastyan')
    expect(list.map((p) => p.name)).not.toContain('kofe')
    expect(list[0]).not.toHaveProperty('price')
    const before = prod('san-sebastyan').stock
    await call(kitchen, 'kitchen.bake', [prod('san-sebastyan').id, 1])
    expect(prod('san-sebastyan').stock).toBe(before + 1)
    await expect(call(kitchen, 'products.bake', [prod('san-sebastyan').id, 1])).rejects.toThrow(/ruxsat yo'q/)
  })

  it('oshxona yoqilganda tarmoq ham yoqiladi, o\'chirilganda qaytadi', async () => {
    let applied = 0
    const call = createApi({ db: () => db, applySettings: () => { applied++ } } as unknown as Host)
    const admin = { user: auth.listUsers(db)[0] }
    await call(admin, 'kitchen.setEnabled', [true])
    expect(auth.getValue(db, 'lan')).toBe('1')
    await call(admin, 'kitchen.setEnabled', [false])
    expect(auth.getValue(db, 'lan')).toBe('0')
    // Tarmoq oldindan yoqilgan bo'lsa, panel o'chirilganda tegilmaydi
    auth.setValue(db, 'lan', '1')
    await call(admin, 'kitchen.setEnabled', [true])
    await call(admin, 'kitchen.setEnabled', [false])
    expect(auth.getValue(db, 'lan')).toBe('1')
    expect(applied).toBe(4)
    await expect(call({ ...admin, remote: true }, 'kitchen.setEnabled', [true])).rejects.toThrow(/asosiy kompyuter/)
  })

  it('PIN bilan kirgan oshxona xodimi faqat oshxona amallarini bajaradi', async () => {
    auth.createUser(db, { login: '', password: '', full_name: 'Aziz', role: 'cashier', pin: '4321', position: 'Oshxonachi' })
    auth.createUser(db, { login: '', password: '', full_name: 'Sotuvchi', role: 'cashier', pin: '5555', position: 'Sotuvchi' })
    const call = createApi({ db: () => db } as Host)
    const kitchen = { user: null, kitchen: true }
    // Oshxona o'chiq bo'lsa kirib bo'lmaydi; yoqilgach faqat Oshxonachi lavozimli xodim kiradi
    await expect(call(kitchen, 'kitchen.pin', ['4321'])).rejects.toThrow(/o'chirilgan/)
    auth.setValue(db, 'kitchen_on', '1')
    await expect(call(kitchen, 'kitchen.pin', ['5555'])).rejects.toThrow(/oshxonachiga tegishli emas/)
    await expect(call({ user: null }, 'kitchen.pin', ['4321'])).rejects.toThrow(/oshxona paneliga/)
    await expect(call(kitchen, 'kitchen.pin', ['0000'])).rejects.toThrow()
    await call(kitchen, 'kitchen.pin', ['4321'])
    order()
    const list = (await call(kitchen, 'kitchen.orders', [])) as { id: number }[]
    await call(kitchen, 'kitchen.start', [list[0].id])
    await expect(call(kitchen, 'pos.sell', [{ lines: [], payment: 'naqd' }])).rejects.toThrow(/ruxsat yo'q/)
    await expect(call(kitchen, 'orders.list', [])).rejects.toThrow(/ruxsat yo'q/)
    // Admin oshxonani o'chirsa, ochiq seans ham to'xtaydi
    auth.setValue(db, 'kitchen_on', '0')
    await expect(call(kitchen, 'kitchen.orders', [])).rejects.toThrow(/o'chirilgan/)
    auth.setValue(db, 'kitchen_on', '1')
    await call(kitchen, 'auth.logout', [])
    await expect(call(kitchen, 'kitchen.orders', [])).rejects.toThrow(/tizimga kiring/)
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

describe('Ish haqi', () => {
  const add = (full_name: string, pin: string, pay: object) =>
    auth.createUser(db, { login: '', password: '', full_name, role: 'cashier', pin, ...pay })
  const id = (name: string) => auth.listUsers(db).find((u) => u.full_name === name)!.id
  const of = (name: string) => payroll(db, today(), today()).find((p) => p.full_name === name)!

  it('soatbay: kelgan va ketgan vaqt orasi, kun bo\'yicha', () => {
    add('Ali', '1111', { pay_type: 'soat', hour_rate: 20000 })
    reports.startVisit(db, id('Ali'))
    // 00:00 dan 02:30 gacha ishlangan
    db.prepare('UPDATE attendance SET came_at = ?, left_at = ?').run(`${today()} 00:00:00`, `${today()} 02:30:00`)
    expect(of('Ali')).toMatchObject({ minutes: 150, earned: 50000 })
    expect(of('Ali').days[0].visits).toEqual([{ from: '00:00', to: '02:30', lost: false, minutes: 150, earned: 50000 }])
    // Stavka o'zgarsa, tugagan ish eski stavkada qoladi
    auth.updateUser(db, id('Ali'), { full_name: 'Ali', phone: '', position: '', role: 'cashier', pay_type: 'soat', hour_rate: 90000 }, U)
    expect(of('Ali').earned).toBe(50000)
  })

  it('foizli: faqat o\'z savdosidan, bekor qilingani hisobga kirmaydi', () => {
    add('Vali', '2222', { pay_type: 'foiz', percent: 2 })
    const kofe = { lines: [{ productId: prod('kofe').id, qty: 2 }], payment: 'naqd' as const }
    sales.createSale(db, kofe, id('Vali'))
    sell('kofe', 1) // boshqa xodimniki
    expect(of('Vali')).toMatchObject({ revenue: 30000, earned: 600 })
    db.prepare('UPDATE sales SET cancelled_at = ? WHERE user_id = ?').run(today(), id('Vali'))
    expect(of('Vali').earned).toBe(0)
  })

  it('donabay: har bir sotilgan donaga bir xil summa', () => {
    add('Guli', '5555', { pay_type: 'dona', item_rate: 2000 })
    sales.createSale(db, { lines: [{ productId: prod('kofe').id, qty: 3 }], payment: 'naqd' }, id('Guli'))
    sales.createSale(db, { lines: [{ productId: prod('kofe').id, qty: 2 }], payment: 'naqd' }, id('Guli'))
    expect(of('Guli')).toMatchObject({ items: 5, earned: 10000 })
  })

  it('stavka kiritilmasa yoki foiz noto\'g\'ri bo\'lsa saqlanmaydi', () => {
    expect(() => add('A', '3333', { pay_type: 'soat' })).toThrow(/soat/)
    expect(() => add('B', '4444', { pay_type: 'foiz', percent: 120 })).toThrow(/Foiz/)
  })
})

describe('mahsulot nomidan rasm aniqlash', () => {
  const cases: [string, string | undefined][] = [
    ['Muzqaymoq', 'muzqaymoq'], ['Мороженое', 'muzqaymoq'], ['ice cream', 'muzqaymoq'], ['Шоколадное мороженое', 'muzqaymoq-shokoladli'],
    ['ice late', 'muzli-kofe'], ['chocolate', undefined],
    ['Чак-чак', 'chak-chak'], ['chak chak', 'chak-chak'], ['Пахлава', 'paxlava'], ['baklava', 'paxlava'], ['Baxlava', 'paxlava'],
    ['Трубочка', 'trubochka'], ['kremli naycha', 'trubochka'], ['Панна котта', 'panna-kotta'], ['Panna cotta', 'panna-kotta'],
    ['Фруктовый салат', 'meva-salati'], ['Meva salati', 'meva-salati'], ['Творожный пирог', 'tvorogli-pirog'], ['Tvorogli pirog', 'tvorogli-pirog'],
    ['Вафли', 'vafli'], ['Waffles', 'vafli'], ['Рулет', 'rulet'], ['Swiss roll', 'rulet'], ['Пряник', 'pryanik'], ['Gingerbread', 'pryanik'],
    ['Слойка', 'qatlama'], ['Qatlama', 'qatlama'], ['Булочка с маком', 'mak-bulka'], ['Makovka', 'mak-bulka'],
    ['Чизкейк', 'chizkeyk'], ['Cheesecake', 'chizkeyk'], ['Тирамису', 'tiramisu'], ['Наполеон', 'napoleon'], ['Брауни', 'brauni'],
    ['Круассан', 'kruassan'], ['Кофе', 'kofe'], ['Капучино', 'latte'], ['Торт', 'shokoladli-tort'], ['Хлеб', 'bulka'], ['Лепешка', 'non'],
    ["O'rik", undefined], ['makaron', 'makaron'],
    // chala va aralash yozilgan nomlar
    ['chiz', 'chizkeyk'], ['Tirami', 'tiramisu'], ['kruas', 'kruassan'], ['napol', 'napoleon'], ['sebas', 'san-sebastyan'], ['chiz keyk', 'chizkeyk'],
    ['Cheеsecake', 'chizkeyk'], ['Чизkейк', 'chizkeyk'], ['Pannа kotta', 'panna-kotta'], ['bakhlava', 'paxlava'], ['Tiramisuuu', 'tiramisu'],
    ['NAPOLYON', 'napoleon'], ['  kruassaaan ', 'kruassan'], ['сан себастьян', 'san-sebastyan'], ['Медовик', 'medovik'],
    ['kofe', 'kofe'], ['kof', undefined], ['qand', undefined], ['mak', undefined],
    // yozuv xatolari
    ['Tiramisuu', 'tiramisu'], ['Napoleonn', 'napoleon'], ['Krussan', 'kruassan'], ['Cheezcake', 'chizkeyk'], ['Chizkek', 'chizkeyk'], ['Pannacota', 'panna-kotta']
  ]
  it.each(cases)('%s → %s', (name, slug) => expect(photoSlug(name)).toBe(slug))
  it('emoji ham kirill va lotinda ishlaydi', () => {
    expect(productEmoji('Круассан')).toBe(productEmoji('kruassan'))
    expect(productEmoji('Торт')).toBe('🎂')
  })
})
