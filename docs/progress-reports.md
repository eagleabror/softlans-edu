# Oylik o‘zlashtirish hisoboti

Har bir o‘quvchining bir oylik davomati, uy vazifalari va imtihon natijalari
bitta joyda. Xodimlar uni guruh bo‘yicha ko‘radi va ota-ona uchrashuviga chop
etadi; xohlagan markaz uni har oy ota-onaga Telegram orqali ham yubora oladi.

## Xodimlar uchun

**O‘quv jarayoni → O‘zlashtirish** (`/progress`):

- guruh va oy tanlanadi (standart: o‘tgan oy);
- jadvalda har bir o‘quvchi: davomat foizi va qatnashgan darslar, topshirilgan
  uy vazifalari va o‘rtacha baho, o‘tgan imtihonlar va o‘rtacha natija;
- o‘quvchi ismi bosilsa, chop etiladigan hisobot ochiladi
  (`/progress/students/<id>?month=YYYY-MM`, A4).

Kim ko‘radi: markaz egasi va admin barcha guruhlarni (filial admini o‘z
filialini), o‘qituvchi faqat o‘z guruhlarini. O‘quvchi hisobotida faqat shu
xodim ko‘ra oladigan guruhlar chiqadi.

**Hisoblash qoidalari** (oy Asia/Tashkent kalendari bo‘yicha):

| Ko‘rsatkich | Qoida |
|---|---|
| Darslar | O‘quvchi ro‘yxatda bo‘lgan, bekor qilinmagan darslar |
| Davomat foizi | (kelgan + kechikkan) / belgilangan darslar. Sababli ham belgilangan hisoblanadi |
| Uy vazifalari | Muddati shu oyga to‘g‘ri kelgan faol vazifalar; foiz baholangan ishlarning o‘rtachasi |
| Imtihonlar | Shu oyda o‘tgan, natijasi e’lon qilingan imtihonlar; qatnashmagan o‘quvchi o‘tmagan hisoblanadi |

## Ota-onaga oylik xabar (ixtiyoriy)

**Bildirishnomalar → Avtomatik eslatmalar → Oylik o‘zlashtirish hisoboti**
(standart holatda o‘chiq). Yoqilganda har oyning 1–3-kunlari bildirishnoma
jarayoni o‘tgan oy uchun xabar tayyorlaydi va tinch vaqtdan keyin yuboradi.
Har ota-onaga oyda bitta xabar; 5-kundan keyin yuborilmagan xabar bekor
qilinadi.

Xabarda faqat o‘quvchining **ismi** (familiyasiz) va raqamlar bor: davomat
foizi, topshirilgan vazifalar va o‘rtacha baho, imtihonlar soni va o‘rtacha
natija. Izohlar, imtihon nomlari va boshqa o‘quvchilar ma’lumoti yo‘q. O‘sha
oyda dars, vazifa yoki imtihon bo‘lmasa, xabar yuborilmaydi.

**Rozilik.** Boshqa bildirishnomalardan farqli o‘laroq, bu xabarda baholar
bor. Shuning uchun u ota-onaning alohida roziligini talab qiladi:

- yangi ulanishda botdagi rozilik matni oylik hisobotni ham sanab o‘tadi va
  `/consent` uni yoqadi;
- avval rozilik bergan ota-onalarga hisobot **o‘z-o‘zidan yoqilmaydi**: ular
  botda `/progress_on` yuboradi;
- `/progress_off` uni o‘chiradi, xodim ham ota-ona sozlamasida o‘chira oladi.

Kod: `apps/api/src/reports/progress*.ts`, rejalashtirish
`apps/api/src/notifications/notifications.ts`, bot buyruqlari
`guardian-webhook.ts`; testlar `apps/api/tests/progress.test.ts`,
`progress-unit.test.ts`.
