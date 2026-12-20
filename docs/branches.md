# Filiallar

## Kim nima qiladi

| Rol | Imkoniyat |
| --- | --- |
| Markaz egasi | Filial qo‘shadi, nomi, manzili, telefonini o‘zgartiradi, arxivlaydi; filiallar hisobotini ko‘radi |
| Admin | Filiallar ro‘yxati va hisobotini ko‘radi; guruh va xonalarni filialga biriktiradi |
| O‘qituvchi, o‘quvchi | Filiallar bo‘limiga kira olmaydi (`403`) |

Admin hozircha barcha filiallarni ko‘radi. Adminni faqat o‘z filiali bilan cheklash ("filial menejeri") keyingi bosqichda.

## Qoidalar

- Filial nomi markaz ichida takrorlanmaydi (katta-kichik harf va ortiqcha bo‘shliqlar hisobga olinmaydi, `409 BRANCH_CONFLICT`).
- Guruh va xona filialga biriktiriladi yoki “Filialsiz” qoladi. Avvaldan bor guruh va xonalar “Filialsiz” hisoblanadi.
- Faqat faol filialga biriktirish mumkin. Arxivlangan filialdagi guruh yoki xonani tahrirlaganda shu filialni saqlab qolish mumkin, lekin boshqa yozuvni unga biriktirib bo‘lmaydi.
- Faol (arxivlanmagan) guruhi yoki faol xonasi bor filialni arxivlab bo‘lmaydi (`409 BRANCH_IN_USE`).
- Faol dars jadvalida guruh va xona boshqa-boshqa filialda bo‘lsa, saqlanmaydi (`409`, “Xona guruh filialidan boshqa filialda joylashgan.”). Ikkalasidan biri filialsiz bo‘lsa, cheklov yo‘q.

## Hisobot

`GET /api/branches/summary?month=YYYY-MM` har bir filial va “Filialsiz” qatori uchun:

- faol guruhlar va faol xonalar soni;
- faol o‘quvchilar: faol guruhlardagi faol a’zolar; bir o‘quvchi bir filialda ikki guruhda bo‘lsa, bir marta sanaladi. Umumiy son (`activeStudentsTotal`) o‘quvchini butun markaz bo‘yicha bir marta sanaydi;
- oy tushumi: tanlangan oyda (Asia/Tashkent) qabul qilingan va bekor qilinmagan to‘lovlar, to‘lov qaysi guruh hisobiga yozilgan bo‘lsa, o‘sha guruh filialiga;
- qarz va muddati o‘tgan qarz: “Qarzdorlar” sahifasidagi hisob bilan bir xil, bugungi holat bo‘yicha.

Arxivlangan guruhning puli ham uning filialida hisoblanadi.

## API

`/api/branches` (markaz egasi va admin):

- `GET /?status`
- `GET /summary?month`
- `POST /`: `{ name, address, phone }` (faqat markaz egasi)
- `PATCH /:id`: `{ name, address, phone, status }` (faqat markaz egasi)

Guruh va xonalarda:

- `branchId` maydoni (`null` = filialsiz) `POST`/`PATCH /api/groups` va `/api/classrooms` orqali o‘rnatiladi;
- ro‘yxatlarda `?branchId=<id>` yoki `?branchId=none` filtri.
