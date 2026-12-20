# O‘qituvchilar davomati

Har bir dars sessiyasi uchun uning o‘qituvchisi darsni o‘tdimi, kechikdimi, kelmadimi yoki o‘rniga boshqa o‘qituvchi dars o‘tdimi, shu yoziladi. Belgilanmagan dars "kelmadi" deb hisoblanmaydi.

## Holatlar

| Holat         | Ma’nosi                                    |
| ------------- | ------------------------------------------ |
| `conducted`   | Dars o‘tdi                                 |
| `late`        | Kechikdi (`lateMinutes`, 1–600 daqiqa)     |
| `absent`      | Kelmadi                                    |
| `substituted` | O‘rinbosar o‘tdi (`substituteTeacherId`)   |
| belgisiz      | Belgilanmagan (hisobotda alohida sanaladi) |

Har bir belgining manbasi saqlanadi: `check_in` (o‘qituvchi o‘zi), `attendance` (davomat olinganda), `manual` (administrator).

## Avtomatik belgilash

- **Darsga keldim.** O‘qituvchi "Mening davomatim" sahifasida o‘z darsi uchun dars boshlanishidan 30 daqiqa oldindan dars tugaguncha "Darsga keldim" tugmasini bosadi. Boshlanishdan 5 daqiqagacha "Dars o‘tdi", undan keyin "Kechikdi" va kechikkan daqiqalar Toshkent vaqti bo‘yicha yoziladi. Qayta bosish birinchi belgini o‘zgartirmaydi.
- **Davomat olinganda.** Darsning o‘z o‘qituvchisi o‘quvchilar davomatini saqlasa va dars hali belgilanmagan bo‘lsa, u "Dars o‘tdi" deb belgilanadi. Administrator davomat olsa, o‘qituvchi belgilanmaydi.

## Administrator belgilashi

Markaz egasi va administratorlar "O‘qituvchilar davomati" sahifasida kun bo‘yicha darslarni ko‘radi, istalgan o‘tgan yoki bugungi darsni belgilaydi, o‘zgartiradi yoki belgini olib tashlaydi. O‘rinbosar faol o‘qituvchi bo‘lishi va darsning o‘z o‘qituvchisi bo‘lmasligi kerak. Bekor qilingan va kelajakdagi darslarni belgilab bo‘lmaydi. Administrator belgilagan darsni o‘qituvchi o‘zi qayta belgilay olmaydi.

## Oylik hisobot

Har bir o‘qituvchi uchun tanlangan oyning bugungacha bo‘lgan, bekor qilinmagan darslari: jami, o‘tdi, kechikdi, kelmadi, o‘rinbosar o‘tdi, belgilanmagan, boshqa o‘qituvchi o‘rniga o‘tgan darslari, jami kechikish daqiqalari va qatnashish foizi: (o‘tdi + kechikdi) / belgilangan × 100.

O‘qituvchi faqat o‘z qatorini ko‘radi. Filial menejeri faqat o‘z filiali guruhlarining darslarini ko‘radi va belgilaydi, o‘rinbosar sifatida o‘z filiali yoki umumiy o‘qituvchini tanlaydi.

## API

`/api/teacher-attendance` (markaz egasi, admin, o‘qituvchi):

- `GET /?start&end&teacherId&groupId&status&page&pageSize`: kunlar bo‘yicha darslar va o‘qituvchi holati (`status=unmarked` belgisizlar uchun). Davr 93 kundan oshmaydi va bugundan keyin bo‘lmaydi.
- `POST /sessions/:id/check-in` `{}`: faqat darsning o‘z o‘qituvchisi.
- `PUT /sessions/:id` `{ status, lateMinutes?, substituteTeacherId?, note? }`: markaz egasi va admin.
- `DELETE /sessions/:id` `{}`: belgini olib tashlash (markaz egasi va admin).
- `GET /report?month=YYYY-MM`: oylik hisobot.

Xatolar: `CHECK_IN_CLOSED`, `TEACHER_ALREADY_MARKED`, `LESSON_CANCELLED`, `LESSON_NOT_STARTED`, `INVALID_SUBSTITUTE`.

Oylik maosh hisob-kitobi hozircha bu ma’lumotdan foydalanmaydi.
