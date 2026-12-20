# O‘quvchi to‘lovlari: Payme va Click (markazning o‘z merchant hisobi)

Bu integratsiya o‘quvchi yoki ota-ona **o‘quv to‘lovini** onlayn to‘lashi uchun.
Pul to‘g‘ridan-to‘g‘ri **markazning o‘z** Payme/Click merchant hisobiga tushadi;
Softlans platforma obunasi uchun ishlatiladigan gateway’lar
([saas-payment-gateways.md](saas-payment-gateways.md)) bu yerda ishlatilmaydi.

## Sozlash (biznes egasi)

1. Serverda `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` o‘rnatilgan bo‘lishi kerak
   (platforma obunasi bilan bir xil kalit; kalitlar markaz va gateway ID’siga
   bog‘lab AES-256-GCM bilan shifrlanadi).
2. **Kassa va bank hisoblari**da faol **bank** hisobini yarating va boshlang‘ich
   qoldig‘ini belgilang — onlayn tushumlar shu hisobga yoziladi.
3. **Moliya → Onlayn to‘lovlar**: Payme (Merchant ID, callback login, kalit) yoki
   Click (Merchant ID, Service ID, Secret Key), bank hisobi, “Yoqilgan” va
   kerak bo‘lsa “Test rejimi”. Saqlash joriy parol (va MFA yoqilgan bo‘lsa kod)
   bilan tasdiqlanadi.
4. Sahifadagi **callback manzili**ni provayder kabinetiga kiriting:
   `/api/integrations/tuition/payme/<gatewayId>` yoki
   `/api/integrations/tuition/click/<gatewayId>` (Click Prepare/Complete uchun bitta manzil).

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
  (`payme_online`/`click_online`), bank hisobiga kassa yozuvi va hisobning
  to‘langan summasi yangilanadi. Payme `CancelTransaction` to‘langan to‘lovni
  `PaymentReversal` va kassa qaytarish yozuvi bilan bekor qiladi.
- Protokol (Payme JSON-RPC, Click MD5 imzo, idempotentlik, 12 soatlik timeout)
  platforma obunasi bilan **bir xil, umumiy kod**da (`payment-callbacks.ts`)
  ishlaydi; o‘quv to‘lovi uchun alohida `tuitionStore` ulanadi.

## Tekshiruv navbati

Payme’da hisob orada naqd to‘langan bo‘lsa, `PerformTransaction` rad etiladi
(pul yechilmaydi). Click’da esa pul Complete’dan oldin yechilgan bo‘ladi:
bunday buyurtma `paid` + **Tekshiruv kerak** holatida saqlanadi, `Payment`
yaratilmaydi. Egasi Click kabinetida pulni qaytaradi yoki boshqa hisobga
qo‘lda yozadi, so‘ng **Onlayn to‘lovlar → Hal qilindi** bilan izoh qoldiradi.

Kod: `apps/api/src/payments/tuition-*.ts`; test:
`apps/api/tests/tuition-payments.test.ts`.
