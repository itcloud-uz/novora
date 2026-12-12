# NOVORA: baza sxemasi va ekranlar rejasi

Holati: **tasdiqlangan va 1–7-bosqichlar yozilgan** (2026-12-10).

## 1. Texnik asos

| Qism | Tanlov |
|---|---|
| Qobiq | Electron (electron-vite) |
| Interfeys | React + TypeScript |
| Baza | SQLite (Electron ichidagi `node:sqlite`), fayl `%APPDATA%\NOVORA\novora.db` |
| Grafiklar | Recharts |
| Chek | Windows printer drayveri orqali, 58 yoki 80 mm |
| O'rnatuvchi | electron-builder (NSIS `.exe`) |

Bazaga faqat Electron'ning asosiy jarayoni yozadi. Rol tekshiruvi ham shu yerda bo'ladi, faqat tugmani yashirish bilan cheklanmaydi. Har bir amal (pishirish, sotuv, bekor qilish) bitta tranzaksiyada bajariladi: yo hammasi saqlanadi, yo hech narsa.

**O'zgarish (2026-12-10):** `.exe` oynasida faqat Kassa va Qarzdorlik qoldi. Qolgan bo'limlar `http://localhost:3000` saytida, uni shu dasturning o'zi tarqatadi.

## 2. Saqlash qoidalari

- **Pul:** butun son, so'mda.
- **Miqdor:** butun son, asosiy birlikda: `g`, `ml`, `dona`. Ekranda kg va litr ko'rsatiladi.
- **Xomashyo tannarxi:** o'rtacha tortilgan narx. Qoldiqning soni va umumiy qiymati saqlanadi, xarid paytida ikkalasiga qo'shiladi.
- **Tayyor mahsulot:** har bir pishirish alohida partiya. Sotuvda eng eski partiyadan boshlab ayiriladi. Shu sababli sotilmagan pishirishni aniq bekor qilish mumkin.
- **O'chirish yo'q:** yozuvlar o'chirilmaydi, "bekor qilingan" yoki "arxiv" deb belgilanadi.

## 3. Baza sxemasi

### Foydalanuvchi va sozlama

| Jadval | Maydonlar |
|---|---|
| `users` | id, login, password_hash, role (admin / cashier), full_name, active |
| `settings` | key, value (do'kon nomi, chek matni, printer, qog'oz eni, eslatma kuni) |

### Ombor

| Jadval | Maydonlar |
|---|---|
| `ingredients` | id, name, unit (g / ml / dona), qty, stock_value, min_qty, archived, created_at |
| `purchases` | id, ingredient_id, qty, total_cost, user_id, created_at |
| `stock_movements` | id, ingredient_id, qty (+/−), value, reason (xarid / pishirish / sotuv / hisobdan chiqarish / bekor), ref_type, ref_id, user_id, created_at |

### Mahsulot va pishirish

| Jadval | Maydonlar |
|---|---|
| `products` | id, name, price, sale_type (dona / vazn), prep_type (oldindan / buyurtmada), recipe_yield, archived |
| `recipe_items` | id, product_id, ingredient_id, qty |
| `batches` | id, product_id, qty, remaining_qty, total_cost, user_id, created_at, cancelled_at |

`recipe_yield` retseptdan qancha mahsulot chiqishini bildiradi. Masalan, bitta san-sebastyan retsepti 8 dona (bo'lak) yoki 1600 g beradi. Vazn bo'yicha sotiladigan mahsulotda `price` 1 kg narxi bo'ladi.

### Kassa

| Jadval | Maydonlar |
|---|---|
| `sales` | id, number, total, cost_total, paid, payment (naqd / karta / nasiya), order_id, user_id, created_at, cancelled_at, cancelled_by |
| `sale_items` | id, sale_id, product_id, name, qty, price, total, cost |
| `sale_item_batches` | sale_item_id, batch_id, qty, cost |

Mahsulot nomi, narxi va tannarxi sotuv paytida nusxalab saqlanadi. Keyin narx o'zgarsa, eski cheklar o'zgarmaydi.

### Qarz va zakaz

| Jadval | Maydonlar |
|---|---|
| `debts` | id, sale_id, first_name, last_name, phone, total, advance, due_date, status (ochiq / yopilgan / bekor), created_at |
| `debt_payments` | id, debt_id, amount, method (naqd / karta), user_id, created_at |
| `orders` | id, customer_name, phone, total, advance, ready_date, status (yangi / tayyorlanmoqda / topshirildi / bekor), created_at |
| `order_items` | id, order_id, product_id, qty, price |

### Moliya

| Jadval | Maydonlar |
|---|---|
| `expenses` | id, category (oylik / ijara / kommunal / boshqa), amount, note, expense_date, user_id |
| `writeoffs` | id, kind (xomashyo / tayyor), ingredient_id, batch_id, qty, value, reason (ortiqcha / yaroqsiz / sotilmadi), user_id, created_at |
| `cash_entries` | id, direction (kirim / chiqim), amount, method (naqd / karta), source (sotuv / qarz to'lovi / avans / xarid / rasxod / qaytarish), ref_id, created_at |

### Hisob formulalari

- **Savdo** = bekor qilinmagan `sales.total` yig'indisi.
- **Tannarx** = shu sotuvlarning `cost_total` yig'indisi.
- **Rasxod** = `expenses` + `writeoffs.value`.
- **Sof foyda** = savdo − tannarx − rasxod.
- **Kassadagi pul** = `cash_entries` kirim − chiqim. Xomashyo xaridi shu yerga chiqim bo'lib yoziladi, foydaga esa faqat tannarx orqali ta'sir qiladi.

## 4. Ekranlar rejasi

Chapda 6 bo'limli menyu, pastida foydalanuvchi nomi va "Chiqish". Kassir faqat Kassa va Qarzdorlikni ko'radi.

| Ekran | Asosiy qismlar | Oynalar |
|---|---|---|
| **Kirish** | login, parol | birinchi ishga tushirishda Admin paroli o'rnatiladi |
| **Ombor** | jadval: nom, qoldiq, minimal chegara, o'rtacha narx, oxirgi kirim sanasi; kam qolganlar sariq, tugaganlar qizil | "+ Qo'shish" (katalog yoki "Boshqa", miqdor, birlik, kirim narxi), harakatlar tarixi |
| **Maxsulotlar** | kartochkalar: narx, tannarx, foyda, tayyor qoldiq; "Pishirilganlar jurnali" yorlig'i | mahsulot va retsept formasi, "Pishirildi", pishirishni bekor qilish |
| **Kassa** | chapda qidiruv va kartochkalar, o'ngda savat va jami summa; "Naqd", "Karta", "Nasiya" tugmalari; "Bugungi cheklar" | vazn kiritish (g/kg), nasiya formasi, chekni ko'rish va chop etish, bekor qilish (Admin) |
| **Qarzdorlik** | qidiruv, ro'yxat; muddati o'tgan qizil, yaqinlashgan sariq | to'lov qabul qilish, to'lovlar tarixi |
| **Moliya** | yorliqlar: Jurnal, Zakazlar, Rasxodlar, Hisobdan chiqarish, Qarzdorlik | zakaz, rasxod va hisobdan chiqarish formalari |
| **Dashboard** | sana filtri, 5 ta ko'rsatkich, grafik, 2 ta pie chart, kam qolganlar, bugungi pishirilgan, sotilgan va qolgan | yo'q |
| **Sozlamalar** (Admin) | foydalanuvchilar, printer, zaxira olish va tiklash | |

"Sozlamalar" 6 bo'limdan tashqari kichik tugma bo'ladi: foydalanuvchi, printer va zaxira uchun joy kerak.

## 5. Bosqichlar

| № | Bosqich | Tekshiruv |
|---|---|---|
| 1 | Loyiha asosi, kirish, rollar, **Ombor** | xomashyo kiritish, ogohlantirish |
| 2 | **Maxsulotlar**, retsept, "Pishirildi" | tannarx, xomashyo yetmasligi, bekor qilish |
| 3 | **Kassa** va chek | ikki turdagi mahsulot sotuvi, bekor qilish |
| 4 | **Qarzdorlik** | qisman va to'liq to'lov, muddat ranglari |
| 5 | **Moliya** | zakaz, rasxod, hisobdan chiqarish |
| 6 | **Dashboard** | ko'rsatkichlar jurnal bilan mos kelishi |
| 7 | Zaxira nusxa, **.exe** yig'ish | o'rnatib ishga tushirish |

Har bir bosqichda hisob-kitob qoidalari avtomatik testlar bilan, ekranlar esa dasturni ishga tushirib tekshiriladi. Chekni qog'ozda faqat sizning termal printeringizda sinash mumkin.

## 6. Tasdiqlash kerak bo'lgan qarorlar

Vazifada aytilmagan joylar. Rozi bo'lsangiz, shunday qilaman.

1. **Qoldiq yetmasa sotuv:** ogohlantirish chiqadi va sotuv **saqlanmaydi**. Manfiy qoldiq bo'lmaydi.
2. **Kassir va qarz to'lovi:** kassir qarz to'lovini ham **qabul qila oladi**.
3. **Zakaz:** avans darhol kassaga kiradi. "Topshirildi" bosilganda zakaz sotuvga aylanadi: qoldiq ayiriladi, savdo yoziladi, qolgan pul naqd, karta yoki nasiya bilan olinadi.
4. **Retsept chiqimi:** retsept bir necha dona yoki grammga yoziladi (`recipe_yield`). Standart qiymati 1 dona.
5. **Xomashyo katalogi:** ro'yxatga `tuz` va `go'sht` ham qo'shiladi, chunki misollaringizda bor.
