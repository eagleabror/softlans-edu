# Imtihonlar

## Kim nima qiladi

| Rol | Imkoniyat |
| --- | --- |
| Markaz egasi, admin | Istalgan faol guruhga imtihon belgilaydi, tahrirlaydi, natija kiritadi, e’lon qiladi, arxivlaydi |
| O‘qituvchi | Faqat o‘ziga biriktirilgan guruhlarda shu ishlarni bajaradi; boshqa guruh imtihoni 404 qaytaradi |
| O‘quvchi | Faol a’zo bo‘lgan guruhlaridagi rejalashtirilgan va e’lon qilingan imtihonlarni ko‘radi; natijasini faqat e’lon qilingandan keyin ko‘radi |

## Qoidalar

- Imtihon 1–10 ta bo‘limdan iborat (masalan, Listening, Reading, Writing), har birining maksimal bali bor. Jami maksimal ball bo‘limlar yig‘indisi.
- O‘tish chegarasi jami maksimal balldan foizda (default 60%).
- Holatlar: `scheduled` (rejalashtirilgan) → `published` (natijalar e’lon qilingan) → `archived`. E’lonni bekor qilsa, natijalar o‘quvchilardan yana yashiriladi.
- Natija: har bir bo‘lim uchun 0 dan shu bo‘lim maksimal baligacha butun son, yoki “kelmadi”. Kelmagan o‘quvchi o‘tmagan hisoblanadi va uning ballari tozalanadi.
- Barcha bo‘limlar kiritilmaguncha natija foizi va “o‘tdi / o‘tmadi” hisoblanmaydi.
- Bo‘sh qoldirilgan qator (ball ham, izoh ham, “kelmadi” ham yo‘q) natijani o‘chiradi.
- Natija kiritilgandan keyin bo‘limlar sonini o‘zgartirib bo‘lmaydi (`409 RESULTS_EXIST`), maksimal ballni kiritilgan balldan pastga tushirib bo‘lmaydi (`409 SCORE_ABOVE_MAX`).
- Arxivdagi imtihon o‘quvchilarga ko‘rinmaydi va natijasi o‘zgartirilmaydi.

## API

Xodimlar (`business_owner`, `admin`, `teacher`), `/api/exams`:

- `GET /groups`
- `GET /?groupId&status&page`: default holatda arxivdan tashqari barchasi
- `POST /`: `{ groupId, title, description, examDate, startTime, durationMinutes, sections, passPercent }`
- `GET /:id`: imtihon, har bir o‘quvchining natijasi va statistika (kiritilgan, kelmagan, o‘tgan, o‘rtacha va eng yuqori foiz)
- `PATCH /:id`: yuqoridagi maydonlar va `status`
- `PUT /:id/results`: `{ results: [{ studentId, scores, absent, comment }] }`

O‘quvchi, `/api/student/exams`:

- `GET /?page`: imtihonlar; `result` faqat e’lon qilingan imtihonda bo‘ladi

## Interfeys

- Xodimlar: “O‘quv jarayoni → Imtihonlar” (`/exams`, `/exams/:id`).
- O‘quvchi kabineti: “Imtihonlarim” (`/student/exams`).
