# Sertifikatlar

## Kim nima qiladi

| Rol | Imkoniyat |
| --- | --- |
| Markaz egasi, admin | Sertifikat beradi (qo‘lda yoki imtihondan o‘tganlarga), ko‘radi, chop etadi, bekor qiladi, markaz logotipini yuklaydi |
| O‘qituvchi | Sertifikat bo‘limiga kira olmaydi (`403`) |
| O‘quvchi | “Sertifikatlarim” bo‘limida faqat o‘zining amaldagi sertifikatlarini ko‘radi va chop etadi |
| Har kim (kirishsiz) | Sertifikatdagi havola orqali `/verify/<kod>` sahifasida uning haqiqiyligini tekshiradi |

## Qoidalar

- Raqam markaz va yil bo‘yicha ketma-ket: `2026-0001`, `2026-0002`, … Yil berilgan sanadan olinadi.
- O‘quvchi ismi, markaz nomi, matn, kurs, natija va sana berilgan paytdagi holatida saqlanadi; keyin o‘quvchi ismi yoki markaz nomi o‘zgarsa ham sertifikat o‘zgarmaydi.
- Qo‘lda berishda guruh ixtiyoriy; kurs nomi bo‘sh bo‘lsa, guruh kursi olinadi. Arxivdagi o‘quvchiga sertifikat berilmaydi.
- Imtihondan berish faqat natijasi e’lon qilingan imtihon uchun ishlaydi (`409 EXAM_NOT_PUBLISHED`). Har bir o‘tgan o‘quvchiga bittadan sertifikat beriladi, natija `84%` ko‘rinishida yoziladi. Shu imtihon uchun amaldagi sertifikati bor o‘quvchi o‘tkazib yuboriladi; javob `{ issued, skipped }`.
- Bekor qilish sabab bilan qilinadi va qaytarilmaydi (`409 NOT_REVOCABLE`, agar allaqachon bekor qilingan bo‘lsa). Bekor qilingan sertifikat tekshirish sahifasida “bekor qilingan” deb ko‘rinadi va o‘quvchi ro‘yxatidan yo‘qoladi.
- Tekshirish kodi 128-bit tasodifiy qiymat (22 belgi, base64url). Ochiq sahifa faqat sertifikatdagi ma’lumotlarni qaytaradi: o‘quvchi ID, guruh, kim bergani va bekor qilish sababi ko‘rsatilmaydi. So‘rovlar daqiqasiga 60 ta bilan cheklangan.

## Markaz logotipi

- Har bir markazda bitta logo bo‘ladi va u markazning barcha sertifikatlarida (oldin berilganlarida ham) medal belgisi o‘rnida chiqadi.
- PNG, JPG yoki WebP, 200 KB gacha. Server fayl boshidagi imzoni e’lon qilingan turga solishtiradi; SVG va boshqa turlar qabul qilinmaydi (`400 INVALID_LOGO`, `400 LOGO_TOO_LARGE`).
- Rasm `Content-Security-Policy: default-src 'none'` sarlavhasi bilan beriladi va manzilidagi `?v=` versiyasi yangilanganda kesh almashadi.

## API

Markaz egasi va admin, `/api/certificates`:

- `GET /?studentId&status&page`
- `POST /`: `{ studentId, groupId, title, courseName, scoreText, issueDate }`
- `POST /from-exam`: `{ examId, title, issueDate }`
- `GET /:id`
- `POST /:id/revoke`: `{ reason }`
- `GET /branding`: `{ logoUrl }`
- `GET /branding/logo`: rasmning o‘zi
- `PUT /branding/logo`: `{ image }`, base64 `data:` URL
- `DELETE /branding/logo`

O‘quvchi, `/api/student/certificates`:

- `GET /`: o‘zining amaldagi sertifikatlari

Ochiq, `/api/public/certificates` (sessiyasiz):

- `GET /:code`: tekshirish uchun ma’lumotlar
- `GET /:code/logo`: shu sertifikat markazining logotipi

## Chop etish

Sertifikat sahifasidagi “Chop etish” tugmasi brauzerning chop etish oynasini ochadi. Chop etishda faqat sertifikatning o‘zi A4 yotiq formatda chiqadi; menyu va tugmalar yashiriladi.
