/** Mahsulot nomlarini taqqoslash uchun: kirill, lotin, o'zbekcha belgilar, ingliz va ruscha yozuvlar bir xil ko'rinishga keltiriladi. */
const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  қ: 'q', ғ: 'g', ҳ: 'h', ў: 'o', ҷ: 'j', ӣ: 'i', ң: 'n', ө: 'o', ү: 'u'
}

// Lotin harflar bilan aralash yozilgan so'zda kirill harflar shakli o'xshash lotin harfi sifatida o'qiladi (masalan «cheеsecake»)
const LOOK: Record<string, string> = { а: 'a', с: 'c', е: 'e', о: 'o', р: 'p', х: 'x', у: 'y', к: 'k', м: 'm', т: 't', в: 'b', н: 'h', і: 'i' }
const CYR_RE = /[а-яёқғҳўҷӣңөүі]/

export function normalizeName(name: string): string {
  return name.toLowerCase()
    .replace(/[^\s\-_.,/()]+/g, (word) => /[a-z]/.test(word) && CYR_RE.test(word) ? word.replace(/[а-яёіқғҳўҷӣңөү]/g, (c) => LOOK[c] ?? CYR[c] ?? c) : word)
    .replace(/[а-яёқғҳўҷӣңөү]/g, (c) => CYR[c] ?? c)
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i').replace(/ß/g, 'ss')
    .replace(/[ʻʼ’'`´‘ʹ]/g, '')
    .replace(/(.)\1+/g, '$1$1')          // ketma-ket 3+ bir xil harf: ikkitaga
    .replace(/\s+/g, ' ').trim()
}

/** Ikki so'z orasidagi farq (harf almashtirish, qo'shish, olib tashlash). */
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = up
    }
  }
  return prev[b.length]
}

/**
 * Nomdagi biror so'z kalit so'zga yaqinmi: yozuv xatosi, chala yozilgan (boshlanishi), bo'lib yoki qo'shib yozilgan bo'lsa ham.
 * Qisqa kalit so'zlar (5 harfgacha) faqat aniq mos keladi.
 */
export function looksLike(name: string, words: string[]): boolean {
  const tokens = name.split(/[^a-z]+/).filter(Boolean)
  const cands = new Set<string>()
  tokens.forEach((t, i) => {
    cands.add(t)
    if (i < tokens.length - 1) cands.add(t + tokens[i + 1])   // «chiz keyk» → «chizkeyk»
  })
  cands.add(tokens.join(''))
  return [...cands].some((c) => c.length >= 4 && words.some((w) => {
    if (c === w) return true
    if (w.length < 6) return false
    if (c.length >= 5 && distance(c, w) <= (w.length >= 9 ? 2 : 1)) return true
    // Chala yozilgan: «chiz», «tirami», «kruas» (kalit so'zning yarmidan ko'pi yozilgan bo'lsa)
    return c.length < w.length && c.length >= Math.ceil(w.length / 2) && distance(c, w.slice(0, c.length)) <= (c.length >= 7 ? 1 : 0)
  }))
}
