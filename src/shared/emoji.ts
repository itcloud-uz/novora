import { normalizeName } from './names'

/** Mahsulot nomiga qarab belgi tanlaydi (tartib muhim: aniqroq so'z oldin). */
const RULES: [RegExp, string][] = [
  [/kofe|coffee|latte|kapuch|americano|espresso|mokko|raf\b/, '☕'],
  [/choy|tea/, '🍵'],
  [/tort|torta/, '🎂'],
  [/medovik|asal/, '🍯'],
  [/chizkeyk|cheesecake|sebast|napoleon|tiramisu|eklyer|ekler/, '🍰'],
  [/kruassan|croissant/, '🥐'],
  [/pirojniy|pirojnoe|keks|cupcake|makaron/, '🧁'],
  [/shokolad|shkalad|chocolate/, '🍫'],
  [/pechenye|cookie|pecheniye/, '🍪'],
  [/ponchik|donat|donut/, '🍩'],
  [/muzqaymoq|morozhenoe|ice/, '🍨'],
  [/vafli|waffle/, '🧇'],
  [/pirog|pie\b|samsa/, '🥧'],
  [/non\b|bulka|bulochka|baget|bread/, '🍞'],
  [/sok|juice|limonad/, '🧃'],
  [/suv\b|water/, '💧']
]

export function productEmoji(name: string): string {
  const n = normalizeName(name)
  return RULES.find(([re]) => re.test(n))?.[1] ?? '🍰'
}

/** Nomdan doimiy yumshoq fon rangi */
export function productTint(name: string): string {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return `hsl(${h} 70% 92%)`
}
