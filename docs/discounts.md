# Chegirmalar

Chegirma qoidalari oylik to‘lov (hisob) yaratilayotganda avtomatik qo‘llanadi.
Sahifa: **Moliya → Chegirmalar** (`/discounts`).

## Qoida turlari

| Qachon qo‘llanadi | Kimga |
| --- | --- |
| Qo‘lda biriktiriladi (`manual`) | Faqat rahbar o‘quvchi profilidan biriktirgan o‘quvchilarga. Muddat (oylar) va izoh bilan. |
| Aka-uka, opa-singil (`sibling`) | Ota-ona telefoni bir xil bo‘lgan faol o‘quvchilardan birinchisidan (qabul sanasi bo‘yicha) boshqalariga. |
| Ikkinchi va keyingi guruh (`multi_group`) | Bir nechta faol guruhda o‘qisa, eng qimmat guruhdan boshqa guruhlariga. |

Har bir qoida **foiz** (1–100) yoki **qat’iy summa** (UZS) bo‘ladi va
boshlanish oyi hamda ixtiyoriy tugash oyiga ega. Qoida turi va miqdor turi
yaratilgandan keyin o‘zgarmaydi; nom, miqdor, oylar va holatni tahrirlash
mumkin.

## Hisoblash tartibi

- Hisob yaratilganda o‘sha oyga mos barcha qoidalar tekshiriladi va **eng katta
  chegirma** tanlanadi. Chegirmalar qo‘shilib ketmaydi.
- Chegirma hisoblangan summadan (proratsiyadan keyin) olinadi va undan oshmaydi.
- Hisobda chegirma summasi va nomi saqlanadi (`discountLabel`). To‘lovlar
  sahifasida «Chegirma (nomi): …» ko‘rinishida chiqadi.
- O‘quvchini guruhga qo‘shishdagi oldindan ko‘rishda ham chegirma va
  to‘lanadigan summa ko‘rsatiladi.
- Qoidani o‘zgartirish yoki arxivlash **faqat keyin yaratiladigan** hisoblarga
  ta’sir qiladi. Mavjud hisoblar o‘zgarmaydi.
- Rahbar hisobdagi chegirmani qo‘lda o‘zgartirsa, belgi «Qo‘lda o‘zgartirilgan»
  bo‘ladi va o‘zgarish tuzatishlar tarixiga yoziladi.

## Ruxsatlar

- Qoida yaratish, tahrirlash, arxivlash va o‘quvchiga biriktirish — faqat
  markaz rahbari (`business_owner`).
- Administratorlar qoidalar va biriktirilgan o‘quvchilarni ko‘radi.
- Filial menejeri faqat o‘z filiali o‘quvchilarining biriktirishlarini ko‘radi.
- Hamma ma’lumot markaz (tenant) bo‘yicha ajratilgan.

## API

| Metod | Yo‘l | Izoh |
| --- | --- | --- |
| GET | `/api/discounts/rules?status=active\|archived` | Qoidalar, biriktirilganlar soni va shu oydagi ta’siri |
| POST | `/api/discounts/rules` | `{name, kind, value, trigger, startMonth?, endMonth?}` |
| PATCH | `/api/discounts/rules/:id` | `{name?, value?, startMonth?, endMonth?, status?}` |
| GET | `/api/discounts/assignments?studentId&ruleId&status` | Qo‘lda biriktirishlar |
| POST | `/api/discounts/assignments` | `{studentId, ruleId, groupId?, startMonth?, endMonth?, note?}`; avtomatik qoida uchun 409 `AUTOMATIC_DISCOUNT`, takror uchun 409 `DISCOUNT_ASSIGNED` |
| PATCH | `/api/discounts/assignments/:id` | `{endMonth?, note?, status?: "ended"}` |
