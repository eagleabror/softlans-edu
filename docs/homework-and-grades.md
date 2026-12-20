# Uy vazifalari va baholar

## Kim nima qiladi

| Rol | Imkoniyat |
| --- | --- |
| Markaz egasi, admin | Markazdagi istalgan faol guruhga vazifa beradi, tahrirlaydi, arxivlaydi, baholaydi, baholar jurnalini ko‘radi |
| O‘qituvchi | Faqat o‘ziga biriktirilgan guruhlarda shu ishlarni bajaradi; boshqa guruh vazifasi 404 qaytaradi |
| O‘quvchi | Faol a’zo bo‘lgan guruhlaridagi faol vazifalarni ko‘radi, baholanmaguncha javob yuboradi va yangilaydi, o‘z baholari va izohlarini ko‘radi |

## Qoidalar

- Muddat Toshkent kalendar sanasi (`YYYY-MM-DD`). Muddatdan keyin yuborilgan javob `late: true` bilan belgilanadi, lekin qabul qilinadi.
- Baholangan javobni o‘quvchi o‘zgartira olmaydi (`409 ALREADY_GRADED`). O‘qituvchi bahoni tozalasa, javob yana ochiladi.
- Baho 0 dan vazifaning maksimal ballgacha butun son. Maksimal ballni qo‘yilgan bahodan pastga tushirib bo‘lmaydi (`409 SCORE_ABOVE_MAX`).
- Qog‘ozda topshirilgan ishni ham onlayn javobsiz baholash mumkin.
- Guruhdan chiqqan o‘quvchining avval yozilgan ishi va bahosi saqlanadi va “Guruhdan chiqqan” deb ko‘rsatiladi.
- Arxivdagi vazifa o‘quvchilarga ko‘rinmaydi, baholanmaydi va jurnal hamda o‘rtacha natijaga kirmaydi.
- O‘rtacha natija har bir baholangan ishning `ball / maksimal ball` ulushlari o‘rtachasi, foizda.

## API

Xodimlar (`business_owner`, `admin`, `teacher`), `/api/homework`:

- `GET /groups`: vazifa berish mumkin bo‘lgan guruhlar
- `GET /?groupId&status=active|archived&page`: vazifalar ro‘yxati, topshirgan va baholanganlar soni bilan
- `POST /`: `{ groupId, title, description, dueDate, maxScore }`
- `GET /:id`: vazifa va har bir o‘quvchining javobi va bahosi
- `PATCH /:id`: `title`, `description`, `dueDate`, `maxScore`, `status`
- `PUT /:id/grades`: `{ grades: [{ studentId, score | null, feedback }] }`
- `GET /gradebook?groupId`: baholar jurnali

O‘quvchi, `/api/student/homework`:

- `GET /?page`: vazifalar, o‘z javobi, bahosi va umumiy o‘rtacha natija
- `PUT /:id/submission`: `{ answer }`

## Interfeys

- Xodimlar: “O‘quv jarayoni → Uy vazifalari” (`/homework`, `/homework/:id`, `/homework/gradebook`).
- O‘quvchi kabineti: “Uy vazifalarim” (`/student/homework`).
