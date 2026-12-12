// Bazada miqdor butun son: g, ml yoki dona. Ekranda kg va litr ko'rsatiladi.
export type BaseUnit = 'g' | 'ml' | 'dona'
export type InputUnit = 'kg' | 'g' | 'litr' | 'ml' | 'dona'

export const INPUT_UNITS: Record<BaseUnit, InputUnit[]> = {
  g: ['kg', 'g'],
  ml: ['litr', 'ml'],
  dona: ['dona']
}

export function baseOf(unit: InputUnit): BaseUnit {
  if (unit === 'kg' || unit === 'g') return 'g'
  if (unit === 'litr' || unit === 'ml') return 'ml'
  return 'dona'
}

export function factor(unit: InputUnit): number {
  return unit === 'kg' || unit === 'litr' ? 1000 : 1
}

export function toBase(value: number, unit: InputUnit): number {
  return Math.round(value * factor(unit))
}

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 })

export function fmtNum(n: number): string {
  return nf.format(n).replace(/ /g, ' ')
}

export function fmtQty(qty: number, unit: BaseUnit): string {
  if (unit === 'dona') return `${fmtNum(qty)} dona`
  if (Math.abs(qty) >= 1000) return `${fmtNum(qty / 1000)} ${unit === 'g' ? 'kg' : 'litr'}`
  return `${fmtNum(qty)} ${unit}`
}

export function fmtMoney(n: number): string {
  return `${fmtNum(Math.round(n))} so'm`
}

/** Mahsulot miqdori: donalab yoki vazn (g) bo'yicha. */
export const fmtSold = (qty: number, saleType: 'dona' | 'vazn') => fmtQty(qty, saleType === 'vazn' ? 'g' : 'dona')

export const lineTotal = (price: number, qty: number, saleType: 'dona' | 'vazn') =>
  saleType === 'vazn' ? Math.round((price * qty) / 1000) : price * qty
