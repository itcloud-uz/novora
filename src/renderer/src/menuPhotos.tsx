import { productEmoji, productTint } from '../../shared/emoji'
import { photoSlug } from '../../shared/photoSlug'

// Tayyor suratlar: assets/menu/<nom>.jpg (har biri asosiy kadriga qirqilgan, 144 px)
const FILES = import.meta.glob('./assets/menu/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const url = (slug: string) => FILES[`./assets/menu/${slug}.jpg`]

export function productPhoto(name: string): string | undefined {
  const slug = photoSlug(name)
  return slug ? url(slug) : undefined
}

/** Mahsulot belgisi: o'z rasmi, bo'lmasa tayyor surat, bo'lmasa nomdan emoji */
export function ProductPic({ name, image }: { name: string; image?: string | null }) {
  const src = image || productPhoto(name)
  if (src) return <img src={src} alt="" />
  return <i className="emo" style={{ background: productTint(name) }}>{productEmoji(name)}</i>
}
