# O‘quvchilar ketishi (churn)

Sahifa: **CRM va jamoa → O‘quvchilar ketishi** (`/churn`). Markaz rahbari va
administratorlar ko‘radi; filial menejeri faqat o‘z filiali o‘quvchilarini.

## Ketish sababi

O‘quvchini arxivlashda oynada ketish sababini tanlash mumkin (ixtiyoriy) va izoh
yozish mumkin:

| Kod | Matn |
| --- | --- |
| `price` | Narx qimmatlik qildi |
| `schedule` | Dars vaqti to‘g‘ri kelmadi |
| `quality` | Ta’lim sifati qoniqtirmadi |
| `moved` | Ko‘chib ketdi |
| `finished` | Kursni tugatdi |
| `academic` | O‘qishda qiyinchilik |
| `other` | Boshqa sabab |

Sabab arxivlangan o‘quvchi profilida ko‘rinadi. Qayta arxivlashda yangi sabab
yoziladi; sababsiz arxivlansa, eskisi saqlanmaydi.

## Ko‘rsatkichlar

- **Oy boshida** — oy boshlanganda ro‘yxatda bo‘lgan (faol yoki vaqtincha
  to‘xtatilgan) o‘quvchilar.
- **Qo‘shildi** — qabul sanasi shu oyda bo‘lganlar.
- **Ketdi** — shu oyda arxivlanganlar (hozir ham arxivda bo‘lsa).
- **Churn** — ketganlar / oy boshidagilar, foizda.
- **O‘rtacha o‘qish muddati** — davr ichida ketganlarning qabul sanasidan
  arxivlangunigacha bo‘lgan o‘rtacha oylari.
- Oylar Toshkent vaqti bo‘yicha hisoblanadi.

## Ketish xavfi

Faol va vaqtincha to‘xtatilgan o‘quvchilar oxirgi 30 kun bo‘yicha baholanadi:

| Belgi | Shart | Ball |
| --- | --- | --- |
| Davomat past | kamida 3 ta belgilangan darsda davomat 70% dan past (50% dan past bo‘lsa 3 ball) | 2–3 |
| Oxirgi 3 darsda yo‘q | oxirgi 3 ta belgilangan darsda yo‘q | 3 |
| To‘lov kechikkan | muddati o‘tgan to‘lanmagan hisob (30 kundan oshsa 3 ball) | 2–3 |
| Guruhga biriktirilmagan | faol, lekin faol guruhi yo‘q | 2 |
| Vaqtincha to‘xtatilgan | holati «to‘xtatilgan» | 2 |

2 va undan yuqori ball — ro‘yxatga tushadi; 4 va undan yuqori — **yuqori xavf**.
Sababli (excused) dars davomat foiziga kirmaydi.

## API

| Metod | Yo‘l | Izoh |
| --- | --- | --- |
| PATCH | `/api/students/:id/status` | `{status, leaveReason?, leaveNote?}`; sabab faqat `archived` bilan |
| GET | `/api/churn/summary?months=1..12` | Oylik churn, sabablar, o‘rtacha muddat, yaqinda ketganlar |
| GET | `/api/churn/at-risk` | Ketish xavfi bor o‘quvchilar (ko‘pi bilan 200) |
