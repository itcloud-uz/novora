# NOVORA: qandolatxona boshqaruv va POS kassa dasturi

Foydalanuvchi bilan **o'zbek tilida (lotin)** gaplashing. Interfeys ham o'zbekcha, pul butun so'mda.
Hozirgi versiya: **1.4.4**. Bu fayl keyingi sessiya uchun ishga tushirish eslatmasi.

## Nima bu
Windows uchun dastur. Ikki qism, bitta jarayon:
- **Kassa (.exe oynasi):** faqat sotuv. Xodim 4 xonali PIN bilan kiradi.
- **Admin sayti:** `http://localhost:3000` (exe ishlab turganda). Dashboard, Maxsulotlar, Ombor, Moliya, Qarzdorlik, Xodimlar. Telefondan ham ochiladi (LAN).
- Ma'lumot: mahalliy SQLite (`node:sqlite`), internet shart emas.

## Stack
Electron 45, electron-vite, React 19, TypeScript, recharts, electron-builder (NSIS), vitest, playwright-core (interfeys sinovi uchun).

## Tuzilma
- `src/main/db.ts`: sxema va migratsiyalar (`addColumn`), yordamchilar `all/get/run/tx/check`.
- `src/main/api.ts`: **yagona** `createApi(host)`; `call(session, name, args)`. Exe IPC orqali (`window.api.call(name, ...args)`, argumentlar yoyiladi), sayt `POST /api` (cookie) orqali chaqiradi. Yo'llar: ochiq (auth.*), `staff(...)`, `admin(...)`, `local()` (faqat shu kompyuterdan).
- `src/main/services/*`: auth, shifts, sales, stock, finance, debts, reports, sms, products.
- `src/main/index.ts` (oyna, zaxira, server), `web.ts`, `tray.ts` (oyna yopilsa trayga tushadi, sayt ishlashda davom etadi), `jobs.ts`, `receipt.ts`.
- `src/renderer/src/App.tsx`: menyu, Login/PinPad, Kassa qobig'i (`isDesktop` bo'yicha). `pages/*`: sahifalar. `ui.tsx`: umumiy komponentlar.
- `src/shared/types.ts`: umumiy turlar. `tests/core.test.ts`: 34 ta test.

## Qoidalar (qaror qilingan)
- **Rollar:** `admin` va `cashier` (ekranda «Xodim»). Admin: login+parol, kassaga «Admin kirishi» orqali kiradi. Xodim: faqat PIN (har xodimda noyob; 5 xato = 60 soniya bloklanadi). Xodim yaratilganda login/parol so'ralmaydi (tasodifiy qo'yiladi).
- **Kassa menyusiz:** yon menyu yo'q, tepada «Ishni tugatish» (xodim) yoki «Chiqish» (admin). Kassada Zakazlar, Qarzdorlik, Smena, Keldim/Ketdim, Mijozlar **yo'q**. Zakaz saytda Moliya ichida, smena Xodimlar → Smena ichida, qarz to'lovi saytda.
- **Smena avtomatik:** PIN bilan kirganda davomat va smena ochiladi. Boshqa xodim kirsa yoki kun o'tsa, oldingi smena «Avtomatik yopildi» (sanalmagan, `counted = NULL`). «Ishni tugatish»da qo'lda hech narsa kiritilmaydi: cheklar, savdo, naqd/karta/nasiya bazadan hisoblanadi va admin saytida (Dashboard, Xodimlar → Smena) ko'rinadi. Naqd pul sanalmaydi, shuning uchun kamomad aniqlanmaydi.
- **Xavfsizlik:** sotuvlar smena yopilgan-yopilmaganidan qat'i nazar Dashboard'da darhol ko'rinadi (smena sotuvlari `user_id` + vaqt oralig'i bo'yicha).
- **Kassadagi Nasiya tugmasi:** savat bo'sh bo'lsa «Yangi qarzdor» oynasi (eski qarz yozish), savatda mahsulot bo'lsa shu mahsulot nasiyaga yoziladi.
- Adminlar xodimlar ro'yxatida/PIN ekranida ko'rinmaydi. Sozlamalar sahifasi menyudan olingan (fayli qolgan, `Settings.tsx`), Mijozlar ham (`Customers.tsx`).
- Kassa chap-o'ng bo'linishi: o'ngda savat ikkiga bo'lingan (tepa: chegirma, jami, raqamli klaviatura, ostida kichik Naqd/Karta/Nasiya; past: tanlangan mahsulotlar). Klaviatura tanlangan mahsulot miqdoriga (vaznda: nuqtasiz gramm, nuqtali kg) yoki chegirma maydoniga yozadi.
- SMS (Eskiz) mavzusi **keyinga surilgan**, kodi bor, sinalmagan.

## Buyruqlar
```powershell
npm install
npx tsc --noEmit            # tur tekshiruvi
npx vitest run              # 34 ta test
npm run dev                 # ishlab chiqish
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'; npm run dist   # release\NOVORA-Setup-X.Y.Z.exe va release\win-unpacked\NOVORA.exe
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
