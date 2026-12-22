# NOVORA: qandolatxona boshqaruv va POS kassa dasturi

Foydalanuvchi bilan **o'zbek tilida (lotin)** gaplashing. Interfeys ham o'zbekcha, pul butun so'mda.
Hozirgi versiya: **1.4.4**. Bu fayl keyingi sessiya uchun ishga tushirish eslatmasi.

## Nima bu
Windows uchun dastur. Ikki qism, bitta jarayon:
- **Kassa (.exe oynasi):** faqat sotuv. Xodim 4 xonali PIN bilan kiradi.
- **Admin sayti:** `http://localhost:3000` (exe ishlab turganda). Dashboard, Maxsulotlar, Ombor, Ta'minotchilar, Moliya (Kassa = kirim-chiqim, Kassirlar, Ish haqi, Zakazlar, Rasxodlar, Qarzdorlik), Xodimlar, Sotuvlar. Telefondan ham ochiladi (LAN).
- Ma'lumot: mahalliy SQLite (`node:sqlite`), internet shart emas.

## Stack
Electron 45, electron-vite, React 19, TypeScript, recharts, electron-builder (NSIS), vitest, playwright-core (interfeys sinovi uchun).

## Tuzilma
- `src/main/db.ts`: sxema va migratsiyalar (`addColumn`), yordamchilar `all/get/run/tx/check`.
- `src/main/api.ts`: **yagona** `createApi(host)`; `call(session, name, args)`. Exe IPC orqali (`window.api.call(name, ...args)`, argumentlar yoyiladi), sayt `POST /api` (cookie) orqali chaqiradi. Yo'llar: ochiq (auth.*), `staff(...)`, `admin(...)`, `local()` (faqat shu kompyuterdan).
- `src/main/services/*`: auth, shifts, sales, stock, finance, debts, reports, sms, products.
- `src/main/index.ts` (oyna, zaxira, server), `web.ts`, `tray.ts` (oyna yopilsa trayga tushadi, sayt ishlashda davom etadi), `jobs.ts`, `receipt.ts`.
- `src/renderer/src/App.tsx`: menyu, Login/PinPad, Kassa qobig'i (`isDesktop` bo'yicha). `pages/*`: sahifalar. `ui.tsx`: umumiy komponentlar.
- `src/shared/types.ts`: umumiy turlar. `tests/core.test.ts`: 123 ta test.

## Qoidalar (qaror qilingan)
- **Rollar:** `admin` va `cashier` (ekranda «Xodim»). Admin: login+parol, kassaga «Admin kirishi» orqali kiradi. Xodim: faqat PIN (har xodimda noyob; 5 xato = 60 soniya bloklanadi). Xodim yaratilganda login/parol so'ralmaydi (tasodifiy qo'yiladi).
- **Kassa menyusiz:** yon menyu yo'q, tepada «Ishni tugatish» (xodim) yoki «Chiqish» (admin). Kassada Zakazlar, Qarzdorlik, Smena, Keldim/Ketdim, Mijozlar **yo'q**. Zakaz saytda Moliya ichida, kassirlar (smena) hisobi Moliya → Kassirlar ichida, qarz to'lovi saytda.
- **Smena avtomatik:** PIN bilan kirganda davomat va smena ochiladi. Boshqa xodim kirsa yoki kun o'tsa, oldingi smena «Avtomatik yopildi» (sanalmagan, `counted = NULL`). «Ishni tugatish»da qo'lda hech narsa kiritilmaydi: cheklar, savdo, naqd/karta/nasiya bazadan hisoblanadi va admin saytida (Dashboard, Moliya → Kassirlar) ko'rinadi. Naqd pul sanalmaydi, shuning uchun kamomad aniqlanmaydi.
- **Xavfsizlik:** sotuvlar smena yopilgan-yopilmaganidan qat'i nazar Dashboard'da darhol ko'rinadi (smena sotuvlari `user_id` + vaqt oralig'i bo'yicha).
- **Kassadagi Nasiya tugmasi:** savat bo'sh bo'lsa «Yangi qarzdor» oynasi (eski qarz yozish), savatda mahsulot bo'lsa shu mahsulot nasiyaga yoziladi.
- Adminlar xodimlar ro'yxatida/PIN ekranida ko'rinmaydi. Sozlamalar sahifasi menyudan olingan (fayli qolgan, `Settings.tsx`), Mijozlar ham (`Customers.tsx`).
- **Ta'minotchilar** (menyu): kirimda ta'minotchi tanlanadi; `nasiya` kirim kassaga tegmaydi, to'lov shu bo'limda. **Pul qarzi**: mahsulotsiz berilgan/olingan pul; alohida ro'yxati menyuda yo'q (`Loans.tsx` qolgan), Kirim-chiqimdan yoziladi va to'lanadi. **Kirim-chiqim** (Moliya → Kassa tabi, `CashFlow`): barcha `cash_entries` va qo'lda kirim/chiqim (`source='qolda'`, foyda hisobiga faqat ijara/kommunal/oylik chiqimi kiradi). Qo'lda yozuvda turi (qarzdorlar: mijoz/pul qarzi to'lovi yoki yangi qarz, `ref`/`ref_id`; ta'minotchi tanlanadi: kirim qarzni oshiradi, chiqim kamaytiradi), hisob (naqd/karta), sana-soat bor va tahrirlanadi; o'zgarishlar `cash_log` da saqlanadi. Sahifa: kartalar va kunlar bo'yicha tarix (har amalda hisob qoldig'i). Tepasida plastik karta ko'rinishida naqd, karta, olgan/bergan qarzlar (qizil), korxona balansi va ta'minotchilar (`money.summary`). Mantiq `services/money.ts` da.
- **Ish haqi** (`services/payroll.ts`, Moliya → Ish haqi): xodimda `pay_type` = oylik | soat | foiz | dona (sotilgan har donaga `item_rate`, vaznli qator = 1 dona). Soatbay: PIN bilan kirgandan «Ishni tugatish»gacha (bugun ochig'i hozirgacha; oldingi kundan qolgani «tugatilmagan», 0). Foizli: o'z sotuvlari jamidan %. Stavka `attendance.rate` va `sales.staff_percent` / `sales.staff_item` ga yoziladi, o'zgarsa tarix siljimaydi.
- **Moliya → Qarzdorlik** (`Debtors.tsx`, `services/debtors.ts`): qarzdor kartochkasi (ism, telefon, manzil), ombor mahsulotini berdik/oldik (kg, litr, dona; ombor o'zgaradi), to'lovlar, tahrirlash. Kassadagi nasiya telefon bo'yicha kartochkaga bog'lanadi. Ro'yxat ikki ustun (biz qarzmiz / bizga qarz), yopilgan hisobda yashil ✓. Ta'minotchidan qarz (nasiya kirim mahsulotlari, `Supplier.owed`) ham shu jadvallarda ko'rinadi, to'lov Ta'minotchi oynasi (`Suppliers.Detail`) orqali. Menyudagi alohida «Qarzdorlik» bo'limi olib tashlangan (`Debts.tsx` qolgan: `DebtModal`, `AddDebt` ishlatiladi).
- Kassa chap-o'ng bo'linishi: o'ngda savat ikkiga bo'lingan (tepa: jami, raqamli klaviatura, ostida kichik Naqd/Karta/Nasiya; past: tanlangan mahsulotlar). Klaviatura tanlangan mahsulot miqdoriga (vaznda: nuqtasiz gramm, nuqtali kg) yoki chegirma maydoniga yozadi. Chegirma savatda emas: tepa qatorda «Ishni tugatish»dan keyingi «Chegirma» tugmasi bosilganda maydon chiqadi.
- **Chegirma** so'mda; eng ko'pi savat jamining `max_discount` foizi (maydonda «N gacha» eslatmasi, ortig'i qirqiladi).
- **Mahsulot rasmi:** nomga qarab tayyor surat (`renderer/src/menuPhotos.tsx`, `assets/menu/*.jpg`); nom `shared/names.ts` bilan normallashadi (kirill/lotin/ingliz, yozuv xatosi), qoidalar `shared/photoSlug.ts` da, topilmasa emoji (`shared/emoji.ts`); mahsulotga o'z rasmini ham yuklash mumkin (`products.image`, 128 px JPEG). Kassada ko'rsatish Maxsulotlar bo'limidagi «Rasm» tugmasi bilan (`settings.show_pics`). Admin sayti `out/renderer` dagi tayyor build'dan beriladi: dev rejimda saytni yangilash uchun `npx electron-vite build` kerak.
- **Yetkazish:** savat sarlavhasidagi «Yetkazish» tugmasi (telefon, manzil, haq; haq jamiga qo'shiladi, `sales.kind/contact_phone/address/delivery_fee`).
- **Kassada «Buyurtma»** (Sotuv | Cheklar | Buyurtma tabi): savatdagi mahsulotlar telefon bilan to'lovsiz zakaz qilib saqlanadi (`orders.create`, avans 0), alohida bo'limda ro'yxat, ustiga bosilsa to'lov (`OrderPay.tsx`), «Atmen» bekor qiladi (xodim ham). Atmen qilingan buyurtmalar (`orders.cancelled_at/by`) kassadagi Cheklar ro'yxatida (`pos.cancelledOrders`) va saytda «Sotuvlar» bo'limida (menyuda Xodimlar ostida, `Sales` — `Finance.tsx` ichida) (`sales.cancelledOrders`, savdoga qo'shilmaydi) ham ko'rinadi. Buyurtmaga izoh (`orders.note`) yoziladi. Tayyor qoldiq buyurtmada band qilinmaydi, to'lov paytida tekshiriladi.
- **Oshxona paneli** (`http://localhost:3000/oshxona`, `pages/Kitchen.tsx`): alohida sahifa, xodim PIN bilan kiradi (`kitchen.pin`, `X-Panel: kitchen` sarlavhasi va alohida `novora_k` cookie), faqat `kitchen.*` amallari. Zakaz holatlari: yangi → tayyorlanmoqda → tayyor → topshirildi. Narx va telefon oshxonaga ko'rsatilmaydi. Panel ixtiyoriy: Xodimlar sahifasidagi tugma (`settings.kitchen_on`, standart o'chiq; yoqilganda `lan` ham yoqiladi, faqat asosiy kompyuterdan); o'chiq bo'lsa zakazlar avvalgidek kassada. Kirish faqat lavozimi «Oshxonachi» xodimga (`auth.isCook`). Omborda yetmasa kartochkada ogohlantirish (`KitchenOrder.shortage`), «Tayyor»da tasdiq so'raladi; ombordan ayirish hamon to'lov paytida. «Pishirish» tabi: oldindan pishiriladigan mahsulotlar va «Pishirildi» tugmasi (`kitchen.products`, `kitchen.bake`).
- SMS (Eskiz) mavzusi **keyinga surilgan**, kodi bor, sinalmagan.

## Buyruqlar
```powershell
npm install
npx tsc --noEmit            # tur tekshiruvi
npx vitest run              # 123 ta test
npm run dev                 # ishlab chiqish
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'; npm run dist   # release\NOVORA-Setup-X.Y.Z.exe va release\win-unpacked\NOVORA.exe
npm run dist:oshxona        # release\oshxona\NOVORA-Oshxona-X.Y.Z.exe (kitchen-app/: /oshxona sahifasi alohida oynada, manzil server.txt da)
```
Test/muhit o'zgaruvchilari: `NOVORA_DATA` (ma'lumot papkasi), `NOVORA_PORT` (standart 3000), `NOVORA_TELEGRAM_API`, `NOVORA_ESKIZ_API` (soxta serverlar uchun).

## Ish tartibi (muhim)
- **Haqiqiy baza:** `%APPDATA%\NOVORA\novora.db`. Sxema o'zgarsa, avval nusxa oling (`VACUUM INTO ...\X.Y.Z-dan-oldin.db`). Nusxalar shu papkada, kunlik zaxira `zaxira\` ichida.
- Interfeysni sinash: `_electron.launch` bilan **vaqtinchalik** `NOVORA_DATA` va boshqa port, oyna ekrandan tashqarida (`setPosition(-4000,0)`). Haqiqiy bazaga tegmang.
- Yangi versiya chiqarishda: `package.json` versiyasini oshiring, tsc + vitest, `npm run dist`, ishlayotgan NOVORA jarayonini (o'zingiz ishga tushirgan bo'lsangiz) to'xtating, exe'ni qayta ishga tushiring, `http://localhost:3000/` 200 qaytarishini tekshiring. **Holatni tekshirmasdan «ishlab turibdi» demang.**
- Foydalanuvchi ekran rasmlari bilan ish tushuntiradi; qisqa, aniq o'zgarish so'raydi. Ortiqcha maydon/tugma qo'shmang.

## Tekshirilmagan narsalar
Haqiqiy termal printer, haqiqiy SMS (Eskiz), haqiqiy Telegram hisobot, telefondan LAN orqali kirish, o'rnatuvchi (`Setup.exe`) 1.4.x uchun jim o'rnatish sinovi.

## Kuzatuvlar
- Bazada hozircha faqat adminlar bor; xodimlarni Xodimlar bo'limida PIN bilan qo'shish kerak.
- Mumkin bo'lgan keyingi ishlar: kassada qarz to'lovi qabul qilish, xodimlar zakaz olishi, sanalmagan smenani majburiy qilish, SMS.
