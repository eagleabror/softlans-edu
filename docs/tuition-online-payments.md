# O‘quvchi to‘lovlari: Payme, Click va Paylov (markazning o‘z merchant hisobi)

Bu integratsiya o‘quvchi yoki ota-ona **o‘quv to‘lovini** onlayn to‘lashi uchun.
Pul to‘g‘ridan-to‘g‘ri **markazning o‘z** Payme/Click/Paylov merchant hisobiga tushadi;
Softlans platforma obunasi uchun ishlatiladigan gateway’lar
([saas-payment-gateways.md](saas-payment-gateways.md)) bu yerda ishlatilmaydi.

## Sozlash (biznes egasi)

1. Serverda `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` o‘rnatilgan bo‘lishi kerak
   (platforma obunasi bilan bir xil kalit; kalitlar markaz va gateway ID’siga
   bog‘lab AES-256-GCM bilan shifrlanadi).
2. **Kassa va bank hisoblari**da faol **bank** hisobini yarating va boshlang‘ich
   qoldig‘ini belgilang — onlayn tushumlar shu hisobga yoziladi.
3. **Moliya → Onlayn to‘lovlar**: Payme (Merchant ID, callback login, kalit) yoki
   Click (Merchant ID, Service ID, Secret Key) yoki Paylov (Merchant ID — UUID,
   callback login va callback paroli), bank hisobi, “Yoqilgan” va
   kerak bo‘lsa “Test rejimi”. Saqlash joriy parol (va MFA yoqilgan bo‘lsa kod)
   bilan tasdiqlanadi.
4. Sahifadagi **callback manzili**ni provayder kabinetiga kiriting:
   `/api/integrations/tuition/payme/<gatewayId>` yoki
   `/api/integrations/tuition/click/<gatewayId>` (Click Prepare/Complete uchun bitta manzil) yoki
   `/api/integrations/tuition/paylov/<gatewayId>` (Paylov’ga callback login va
   parol bilan birga beriladi).

Ishlatilgan merchant/service ID va test rejimi keyin o‘zgartirilmaydi. Test
rejimidagi to‘lovlar `test.paycom.uz` orqali o‘tadi va **hech qachon** to‘lov,
kassa yoki qarz yozuviga ta’sir qilmaydi.

## Oqim

- O‘quvchi portali **To‘lovlarim** sahifasida qoldig‘i bor hisob yonida
  “Payme/Click orqali to‘lash” tugmasi chiqadi. Buyurtma hisobning **butun
  qolgan summasiga** server tomonidan yaratiladi (12 soat amal qiladi).
- Ota-onaning portal hisobi bo‘lmasa, administrator **To‘lovlar** jadvalida
  “Payme/Click havolasi” orqali havola yaratib yuboradi.
- Bitta hisob uchun bir vaqtda faqat bitta faol buyurtma bo‘ladi (ikki marta
  to‘lashning oldini oladi).
- Provayder to‘lovni tasdiqlaganda bitta tranzaksiyada: `Payment`
  (`payme_online`/`click_online`/`paylov_online`), bank hisobiga kassa yozuvi va hisobning
  to‘langan summasi yangilanadi. Payme `CancelTransaction` to‘langan to‘lovni
  `PaymentReversal` va kassa qaytarish yozuvi bilan bekor qiladi.
- Protokol (Payme JSON-RPC, Click MD5 imzo, idempotentlik, 12 soatlik timeout)
  platforma obunasi bilan **bir xil, umumiy kod**da (`payment-callbacks.ts`)
  ishlaydi; o‘quv to‘lovi uchun alohida `tuitionStore` ulanadi.

## Paylov Checkout

- To‘lov havolasi: `https://my.paylov.uz/checkout/create/<base64>`, ichida
  `merchant_id`, `amount` (so‘mda), `account.order_id` va `return_url`.
- Paylov callback’i JSON-RPC 2.0 va Basic Auth (callback login + parol) bilan
  keladi. Noto‘g‘ri login/parol `401` oladi.
  - `transaction.check` — buyurtma, summa (`amount_tiyin` yoki `amount`) va
    valyuta (860) tekshiriladi; hisob boshqa usulda to‘langan bo‘lsa rad etiladi.
  - `transaction.perform` — pul yechilgandan keyin keladi: `Payment`
    (`paylov_online`), kassa yozuvi va hisob yangilanadi. Bir xil
    `transaction_id` bilan qayta kelgan so‘rov yana `0` oladi, ikkinchi marta
    yozilmaydi; buyurtmaga boshqa tranzaksiya kelsa rad etiladi.
- Javob statuslari: `0` OK, `5` noto‘g‘ri summa, `303` buyurtma topilmadi,
  `3` texnik xato (qayta urinish mumkin), `1` buyurtmani to‘lab bo‘lmaydi
  (yopilgan, muddati o‘tgan yoki hisob to‘langan).
- Paylov callback’larini imzolamaydi; himoya faqat Basic Auth. Shuning uchun
  callback paroli uzun va tasodifiy bo‘lsin (kamida 8 belgi, AES-GCM bilan
  shifrlab saqlanadi).
- Paylov kabinetida bekor qilingan (refund) to‘lov avtomatik qaytarilmaydi:
  egasi uni **To‘lovlar** bo‘limida “Qaytarish” bilan qo‘lda bekor qiladi.
  Paylov’ning alohida test (sandbox) manzili hujjatlarda yo‘q; “Test rejimi”
  faqat to‘lovlarni hisobga yozmaslikni bildiradi.

## Paylov Subscribe: saqlangan karta va avtomatik to‘lov

**Sozlash.** Paylov bo‘limidagi “Subscribe API” maydonlariga Paylov onboarding’da
berilgan consumer key, consumer secret, API foydalanuvchi nomi va paroli
kiritiladi. Ular bitta shifrlangan blok (AES-256-GCM, gateway’ga bog‘langan)
sifatida saqlanadi va hech qachon API javobida qaytmaydi. API manzili
`PAYLOV_API_URL` (standart `https://gw2.paylov.uz`). Paylov production’da
chaqiruvchi IP manzillarni oq ro‘yxatga kiritadi: server IP manzilini Paylov’ga
bering.

**Karta bog‘lash.** O‘quvchi portali → **To‘lovlarim** → “Karta bog‘lash”. Server
`createBindLink` orqali bir martalik Paylov sahifasini ochadi; karta raqami va
SMS kod **faqat Paylov sahifasida** kiritiladi. Qaytgach server
`bindSession/<token>/status` orqali tekshiradi va faqat Paylov `cardId`,
yashirilgan raqam (`860012******9012`), turi va amal muddatini saqlaydi. Karta
o‘chirilganda Paylov’da ham `deleteUserCard` chaqiriladi.

**Saqlangan karta bilan to‘lash.** Hisob yonidagi “•••• 9012 bilan to‘lash”:

1. `TuitionOrder` (`origin: card`) hisobning butun qolgan summasiga yaratiladi.
   Shu hisob uchun ochiq checkout havolasi bo‘lsa, karta to‘lovi boshlanmaydi
   (va aksincha).
2. Buyurtma atomik “egallanadi” (`chargeStartedAt`), shuning uchun parallel
   so‘rovlar ikkinchi chek yarata olmaydi.
3. `receipts/create` → `receipts/pay`, so‘ng natija **har doim**
   `getTransactions` orqali tekshiriladi. `payed` va summa mos kelsa, Checkout
   bilan bir xil yo‘l bilan `Payment` (`paylov_online`) va kassa yozuvi yaratiladi.
   Bir xil Paylov tranzaksiyasi ikki marta yozilmaydi (callback kelsa ham).
4. Aniq rad etish (`insufficient_funds`, `card_expired` …) buyurtmani yopadi va
   o‘quvchiga o‘zbekcha sabab ko‘rsatiladi. Javob yo‘qolsa yoki Paylov
   `pending` desa, buyurtma ochiq qoladi va rejalashtiruvchi keyin hal qiladi.
   Summasi mos kelmagan yechim **Tekshiruv kerak** navbatiga tushadi.

**Avtomatik to‘lov.** O‘quvchi bitta kartada “Avtomatik to‘lov”ni yoqadi.
`POST /api/internal/billing/autopay` (Bearer `BILLING_SCHEDULER_SECRET`,
`PAYLOV_AUTOPAY_ENABLED=true` bo‘lishi shart) har chaqirilganda:

- natijasi noma’lum qolgan karta buyurtmalarini Paylov yozuvidan hal qiladi
  (chek ID saqlanmay qolgan, 10 daqiqadan eski urinish yopiladi; 1 soatdan
  keyin ham to‘lanmagan chek yopiladi);
- muddati kelgan (`dueDate <= bugun`) to‘lanmagan hisoblarni kartadan yechadi:
  har hisob uchun **kuniga bitta**, jami **uchta** urinish; karta rad etilsa,
  o‘sha kuni boshqa hisoblar uchun urinilmaydi.

GitHub Actions `tuition-autopay.yml` uni har kuni 10:07 (Toshkent) da bitta so‘rov
bilan chaqiradi (qayta urinishsiz). Yoqish uchun repo o‘zgaruvchisi
`AUTOPAY_SCHEDULER_URL=https://<api>/api/internal/billing/autopay` va server
`PAYLOV_AUTOPAY_ENABLED=true` kerak.

**Cheklovlar.** Paylov’dagi qaytarish (refund) avtomatik kelmaydi — egasi
to‘lovni **To‘lovlar**da qo‘lda bekor qiladi. Paylov hujjatida sandbox manzili
yo‘q; sinov uchun `PAYLOV_API_URL` ni Paylov bergan test manziliga o‘zgartiring.
Karta bog‘lash webhook’i ishlatilmaydi: holat o‘quvchi qaytganda so‘raladi.

## Tekshiruv navbati

Payme’da hisob orada naqd to‘langan bo‘lsa, `PerformTransaction` rad etiladi
(pul yechilmaydi). Click va Paylov’da esa pul Complete/perform’dan oldin
yechilgan bo‘ladi: bunday buyurtma `paid` + **Tekshiruv kerak** holatida
saqlanadi, `Payment` yaratilmaydi. Egasi Click yoki Paylov kabinetida pulni
qaytaradi yoki boshqa hisobga qo‘lda yozadi, so‘ng **Onlayn to‘lovlar → Hal
qilindi** bilan izoh qoldiradi.

Kod: `apps/api/src/payments/tuition-*.ts`, `paylov-*.ts`; test:
`apps/api/tests/tuition-payments.test.ts`, `paylov-subscribe.test.ts`,
`paylov-api.test.ts`.
