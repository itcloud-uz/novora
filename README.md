# NOVORA

Qandolatxona uchun boshqaruv va POS kassa dasturi. Internetsiz ishlaydi.

## O'rnatish

`release\NOVORA-Setup-1.0.0.exe` faylini ishga tushiring. Dastur raqamli imzosiz, shuning uchun Windows ogohlantirishi mumkin: "Batafsil" → "Baribir ishga tushirish".

Birinchi ochilganda Admin login va paroli yaratiladi. Parolni eslab qoling: uni tiklash imkoni yo'q.

## Ikki qism

| Qism | Qayerda | Bo'limlar |
|---|---|---|
| Kassa | NOVORA dasturi (`.exe`) | Kassa, Zakazlar, Qarzdorlik |
| Boshqaruv sayti | brauzerda `http://localhost:3000` | Dashboard, Maxsulotlar, Ombor, Moliya, Qarzdorlik, Xodimlar |

Saytni Kassa dasturi tarqatadi: **dastur ochiq bo'lmasa, sayt ochilmaydi**. Sayt faqat shu kompyuterdan ochiladi. Login va parol ikkalasida bir xil.

## Ish boshlash tartibi

1. **Xodimlar:** har bir xodimga ism va 4 xonali PIN. Kassaga PIN bilan kiriladi; zakaz va sotuvda xodim ismi yoziladi.
2. **Ombor:** xomashyo kirimi va minimal chegaralar.
3. **Maxsulotlar:** mahsulot, narx va retsept; keyin "Pishirildi".
4. **Kassa** (dasturda): sotuv.

## Ma'lumotlar

Baza: `%APPDATA%\NOVORA\novora.db`. Har kuni avtomatik nusxa olinadi (`%APPDATA%\NOVORA\zaxira`, oxirgi 30 tasi).

## Kundalik ish

- **Zakazlar:** saytda, Moliya → Zakazlar bo'limida (faqat Admin).

- **Ish boshlash va tugatish:** PIN bilan kirilganda davomat va smena o'zi ochiladi. «Ishni tugatish» ularni yopadi; kassadagi pulni yozish ixtiyoriy.

- **Oynani yopish:** dastur soat yonidagi belgida ishlashda davom etadi va sayt ochiq qoladi. Butunlay yopish: belgini o'ng tugma bilan bosib «Chiqish».

- **Xato yozuv:** xomashyo kirimi Ombor → Tarix ichida, hisobdan chiqarish Moliya ichida bekor qilinadi.
- **Qarzdorlar:** daftardagi eski qarz Kassada savat bo'sh paytda «Nasiya» tugmasi (yoki saytda Qarzdorlik → «Qarzdor qo'shish») orqali yoziladi; qarz to'lovi saytda qabul qilinadi (savdo va omborga ta'sir qilmaydi).

## Dasturchi uchun

```powershell
npm install
```

```powershell
npm run dev
```

```powershell
npm test
```

```powershell
npm run dist
```

Sxema va ekranlar rejasi: [docs/REJA.md](docs/REJA.md).
