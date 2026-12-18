/** Mahsulot nomlarini taqqoslash uchun: kirill, lotin, o'zbekcha belgilar, ingliz va ruscha yozuvlar bir xil ko'rinishga keltiriladi. */
const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  қ: 'q', ғ: 'g', ҳ: 'h', ў: 'o', ҷ: 'j', ӣ: 'i', ң: 'n', ө: 'o', ү: 'u'
}

export function normalizeName(name: string): string {
  return name.toLowerCase()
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

/** Nomdagi biror so'z kalit so'zga yaqinmi (yozuv xatosi bo'lsa ham). Qisqa so'zlar faqat aniq mos keladi. */
export function looksLike(name: string, words: string[]): boolean {
  const tokens = name.split(/[^a-z]+/).filter((t) => t.length >= 5)
  return tokens.some((t) => words.some((w) => {
    if (w.length < 6) return t === w
    return distance(t, w) <= (w.length >= 9 ? 2 : 1)
  }))
}
