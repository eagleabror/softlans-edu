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

## Filial menejeri

Filialga biriktirilgan administrator **filial menejeri** bo‘ladi. Markaz egasi uni "Jamoa" sahifasidagi "Filial" ustunida tanlaydi (`PATCH /api/team/:id/branch`, `{ branchId }`, `null` = butun markaz). Yangi xodim qo‘shishda ham filialni tanlash mumkin. O‘qituvchilarni ham filialga biriktirish mumkin. Filialga biriktirilmagan o‘qituvchilar umumiy hisoblanadi va hamma filiallarda dars bera oladi.

Filial menejeri:

- faqat o‘z filialining guruhlari, xonalari va darslarini ko‘radi va o‘zgartiradi. Yangi guruh va xona avtomatik o‘z filialiga tushadi. Ularni boshqa filialga o‘tkazib bo‘lmaydi (`403 BRANCH_SCOPE`);
- guruhga o‘z filiali yoki umumiy o‘qituvchilarni biriktiradi;
- "Jamoa" sahifasida o‘z filiali xodimlarini ko‘radi va faqat o‘z filiali uchun o‘qituvchi qo‘shadi;
- filiallar hisobotida faqat o‘z filiali qatorini ko‘radi;
- bosh sahifada o‘z filiali ko‘rsatkichlarini ko‘radi (guruhlar, darslar, xonalar, xodimlar). Markaz tushumi u yerda ko‘rinmaydi;
- markaz kassasi, xarajatlari va moliyaviy tahlillariga kira olmaydi (`403 BRANCH_SCOPE`). Yangi to‘lovda kassa hisobini tanlash ochiq qoladi.

O‘quvchilar, to‘lovlar, qarzdorlar, lidlar, davomat, uy vazifalari va imtihonlar hozircha markaz bo‘yicha umumiy. Ularni filial bo‘yicha cheklash keyingi bosqich.

Faol xodimi bor filialni arxivlab bo‘lmaydi (`409 BRANCH_IN_USE`).
