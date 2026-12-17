import { productEmoji, productTint } from '../../shared/emoji'

// Tayyor suratlar: assets/menu/<nom>.jpg (har biri asosiy kadriga qirqilgan, 144 px)
const FILES = import.meta.glob('./assets/menu/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const url = (slug: string) => FILES[`./assets/menu/${slug}.jpg`]

// Tartib muhim: aniqroq nom oldin turadi
const RULES: [RegExp, string][] = [
  [/sebast/, 'san-sebastyan'],
  [/baxmal|velvet|qizil/, 'qizil-baxmal'],
  [/tiramisu/, 'tiramisu'],
  [/napoleon/, 'napoleon'],
  [/medovik|asal/, 'medovik'],
  [/brauni|brownie/, 'brauni'],
  [/makaron|macaron/, 'makaron'],
  [/ekler|eklyer|eclair/, 'ekler'],
  [/fondan|fondant|lava/, 'fondan'],
  [/tart\b|tartaletka|tartalet/, 'tart'],
  [/kruassan|croissant/, 'kruassan'],
  [/pankeyk|pancake|blin|oladi/, 'pankeyk'],
  [/muffin|makfin|kapkeyk|cupcake/, 'muffin'],
  [/chizkeyk|cheesecake/, 'chizkeyk'],
  [/tort|torta/, 'shokoladli-tort'],
  [/bulka|bulochka|baton|qolip|xleb|buxanka|bread/, 'bulka'],
  [/\bnon\b|patir|lepyoshka|lepeshka|tandir|obi ?non|kulcha/, 'non'],
  [/muzli|\bays\b|\bice\b|sovuq|frappe|frappuchino/, 'muzli-kofe'],
  [/moka|mokko|mocha|\braf\b/, 'moka'],
  [/latte|kapuch|cappuc|flat/, 'latte'],
  [/kofe|coffee|americano|espresso/, 'kofe']
]

export function productPhoto(name: string): string | undefined {
  const n = name.toLowerCase()
  let slug = RULES.find(([re]) => re.test(n))?.[1]
  if (slug === 'muffin' && /shokolad|shkalad|chocolate/.test(n)) slug = 'muffin-shokoladli'
  return slug ? url(slug) : undefined
}

/** Mahsulot belgisi: o'z rasmi, bo'lmasa tayyor surat, bo'lmasa nomdan emoji */
export function ProductPic({ name, image }: { name: string; image?: string | null }) {
  const src = image || productPhoto(name)
  if (src) return <img src={src} alt="" />
  return <i className="emo" style={{ background: productTint(name) }}>{productEmoji(name)}</i>
}
