import { looksLike, normalizeName } from './names'

// Tartib muhim: aniqroq nom oldin turadi. Nom avval normalizeName bilan lotinga o'tkaziladi
// (kirill, ruscha, inglizcha yozuvlar ham mos keladi). Uchinchi qiymat: yozuv xatosi uchun kalit so'zlar.
const RULES: [RegExp, string, string[]?][] = [
  [/sebast/, 'san-sebastyan', ['sebastyan', 'sebastian', 'sansebastyan', 'sebastiyan']],
  [/baxmal|bahmal|velvet|qizil/, 'qizil-baxmal', ['baxmal', 'velvet']],
  [/tiramis/, 'tiramisu', ['tiramisu']],
  [/napoleon|napaleon|napalion/, 'napoleon', ['napoleon']],
  [/medovik|medovnik|medovi|asal/, 'medovik', ['medovik']],
  [/brauni|browni|brawni/, 'brauni', ['brauni', 'brownie']],
  [/makaron|macaron|makarun/, 'makaron', ['makaron', 'macaron']],
  [/ekler|eklyer|eclair|eklair/, 'ekler', ['eclair', 'eklyer']],
  [/fondan|fondant|fondu|\blava\b|lava ?cake/, 'fondan', ['fondan', 'fondant', 'fondyu']],
  [/tart\b|tartaletka|tartalet|tartlet/, 'tart', ['tartaletka']],
  [/kruassan|croissant|kruasan|kruasson|kruassan|krasan/, 'kruassan', ['kruassan', 'croissant']],
  [/pankeyk|pancake|pankek|blin|oladi|oladya|oladyi/, 'pankeyk', ['pankeyk', 'pancake', 'pankeik']],
  [/muffin|makfin|maffin|kapkeyk|kapkeik|cupcake|kekc|keks/, 'muffin', ['muffin', 'cupcake', 'kapkeyk', 'maffin']],
  [/chizkeyk|cheesecake|cheezcak|cheezkeyk|chiz ?cak|chees ?cak|cheezkeyk|chizkeik|chizkek|cheesecak|chiz ?keyk|sirnik|tvorojni.*tort/, 'chizkeyk', ['chizkeyk', 'cheesecake', 'chizkeik', 'cheezkeyk']],
  // Muzqaymoq «ice»dan oldin turishi kerak (ice cream muzli kofe emas)
  [/muzqaymoq|muzkaymoq|morojen|morozhen|ice ?cream|icecream|ays ?krem|ays ?krim|aiskrim|dondurma|gelato|plombir|sorbet|eskimo|ayskrim/, 'muzqaymoq', ['muzqaymoq', 'morojenoe', 'icecream', 'gelato', 'plombir']],
  [/pann?a ?(kot|cot)/, 'panna-kotta', ['pannacotta', 'pannakotta']],
  [/paxlava|pahlava|baklava|baxlava|baklawa|paklava|paxlova/, 'paxlava', ['paxlava', 'baklava', 'pahlava']],
  [/chak ?-?chak|chakchak|chek ?-?chek/, 'chak-chak', ['chakchak']],
  [/trubochka|trubo?ch|naycha|kremli ?nay|kremnay|cream ?horn|trubka|zaxarka/, 'trubochka', ['trubochka', 'cream horn']],
  [/vafli|vafl|waffle|vaffl|vofli|wafli/, 'vafli', ['waffle', 'vafli']],
  [/rulet|roulade|swiss ?roll|rulo\b|\broll\b|roll$/, 'rulet', ['rulet', 'roulade']],
  [/pryanik|pryanig|gingerbread|jingerbread|pechen|cookie|kukis|pecheniy|pecheny/, 'pryanik', ['pryanik', 'gingerbread']],
  [/qatlama|sloyka|sloyk|sloen|bulbul|bulbuliy|yuvasi|uyasi|nest|katlama/, 'qatlama', ['qatlama', 'sloyka', 'bulbuluyasi']],
  [/makov|mak ?(bulk|bulochk|rulet|rolet|nan)|bulochka s mak|makli|poppy|maklibulka/, 'mak-bulka', ['makovka', 'poppy']],
  [/tvorog|tvarog|tvoroj|cottage|gatov|pirog(?!niy|noe)|pirozhok(?!ie)/, 'tvorogli-pirog', ['tvorog', 'tvarog', 'cottage']],
  [/tort|torta|torti|cake\b/, 'shokoladli-tort', ['shokoladli', 'shokolad']],
  [/meva ?salat|salat ?meva|fruit ?salad|frukt|fruct|meva$|mevali ?salat/, 'meva-salati', ['fruitsalad', 'fruktoviy']],
  [/bulka|bulochka|bulochk|baton|qolip|xleb|hleb|buxanka|buhanka|bread|baget|baguette/, 'bulka', ['bulochka', 'buxanka', 'baguette']],
  [/\bnon\b|patir|lepyoshka|lepeshka|lepyoshk|tandir|tandur|obi ?non|kulcha|kulche/, 'non', ['lepeshka', 'lepyoshka']],
  [/muzli|\bays\b|\bice\b|sovuq|sovuk|frappe|frappuchino|iced|cold/, 'muzli-kofe', []],
  [/moka|mokko|mocha|\braf\b/, 'moka', ['mocha']],
  [/\blat+e\b|latte|kapuch|cappuc|kapucc|flat|flet ?uayt|white/, 'latte', ['cappuccino', 'kapuchino', 'cappucino']],
  [/kofe|kofye|coffee|cofee|kofi|americano|amerikano|espresso|espreso|ekspres/, 'kofe', ['americano', 'espresso', 'amerikano', 'kofeyn']]
]

/** Nomga mos tayyor surat nomi (assets/menu/<nom>.jpg) yoki undefined. */
export function photoSlug(name: string): string | undefined {
  const n = normalizeName(name)
  let slug = (RULES.find(([re]) => re.test(n)) ?? RULES.find(([, , words]) => words?.length && looksLike(n, words)))?.[1]
  if (slug === 'muffin' && /shokolad|shkalad|chocolate|choko|kakao|cocoa/.test(n)) slug = 'muffin-shokoladli'
  if (slug === 'muzqaymoq' && /shokolad|shkalad|chocolate|choko|kakao|cocoa|strawberry|qulupnay/.test(n)) slug = 'muzqaymoq-shokoladli'
  return slug
}
