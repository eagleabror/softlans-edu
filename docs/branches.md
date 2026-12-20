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
- bosh sahifada o‘z filiali ko‘rsatkichlarini ko‘radi (guruhlar, darslar, xonalar, xodimlar, o‘quvchilar, tushum va qarz). Butun markaz tushumi u yerda ko‘rinmaydi;
- markaz kassasi, xarajatlari va moliyaviy tahlillariga kira olmaydi (`403 BRANCH_SCOPE`). Yangi to‘lovda kassa hisobini tanlash ochiq qoladi.

Faol xodimi bor filialni arxivlab bo‘lmaydi (`409 BRANCH_IN_USE`).

## O‘quvchilar va to‘lovlar filial bo‘yicha

Har bir o‘quvchining **uy filiali** bor (`branchId`, `null` = filialsiz). Markaz egasi uni o‘quvchi formasidagi "Filial" maydonida tanlaydi, ro‘yxatda "Filial" ustuni va `?branchId=<id>|none` filtri bor.

Filial menejeri:

- uy filiali o‘z filiali bo‘lgan yoki o‘z filiali guruhida o‘qiyotgan o‘quvchilarni ko‘radi. Boshqa filial guruhida ham o‘qiyotgan o‘quvchining uy filiali "Boshqa filial" deb ko‘rinadi va uni boshqa filialga o‘tkaza olmaydi (`403 BRANCH_SCOPE`);
- yaratgan va Excel’dan import qilgan o‘quvchilari avtomatik o‘z filialiga tushadi;
- filialsiz o‘quvchilarni ko‘rmaydi: markaz egasi ularni filialga biriktirgach ko‘rinadi;
- guruhga faqat o‘zi ko‘ra oladigan o‘quvchini qo‘shadi;
- "To‘lovlar" sahifasida faqat o‘z filiali guruhlarining hisoblari va to‘lovlarini ko‘radi, to‘lovni faqat ularga qabul qiladi. Boshqa filial hisobi `404` qaytaradi;
- "Qarzdorlar" ro‘yxati, qarz eksporti va onlayn to‘lov havolalari ham faqat o‘z filiali guruhlari bo‘yicha;
- bosh sahifada o‘z filiali o‘quvchilari, tushumi va qarzini ko‘radi;
- oylik hisob yaratish va avtomatik hisob sozlamalari faqat markaz bo‘yicha (`403`).

## O‘quv jarayoni, lidlar va bildirishnomalar filial bo‘yicha

Filial menejeri:

- davomatda faqat o‘z filiali guruhlarining darslarini ko‘radi va belgilaydi, darsni bekor qiladi. Boshqa filial guruhi yoki darsi `404` qaytaradi;
- uy vazifalari, baholar jurnali va imtihonlarni faqat o‘z filiali guruhlari uchun yaratadi va ko‘radi;
- sertifikatlarni faqat o‘zi ko‘ra oladigan o‘quvchilarga beradi va ko‘radi, imtihon bo‘yicha sertifikatni faqat o‘z filiali imtihonidan beradi. Sertifikatdagi logo butun markazniki: uni faqat markaz egasi yoki markaz administratori o‘zgartiradi (`403 BRANCH_SCOPE`);
- faqat o‘z filiali lidlarini, ularning sinov darslari va qayta aloqa vazifalarini ko‘radi. Yangi lid avtomatik o‘z filialiga tushadi, lidni boshqa filialga o‘tkaza olmaydi. Sinov darsiga o‘z filiali guruhi va o‘z filiali yoki umumiy o‘qituvchini, mas’ul sifatida o‘z filiali yoki umumiy xodimni tanlaydi. Lid statistikasi ham faqat o‘z filiali bo‘yicha;
- ota-onalar Telegram ulanishlari va xabarlar tarixini faqat o‘zi ko‘ra oladigan o‘quvchilar bo‘yicha ko‘radi.

Lidning filiali (`branchId`, `null` = filialsiz) markaz egasi tomonidan lid formasida tanlanadi. Ro‘yxatda "Filial" ustuni va `?branchId=<id>|none` filtri bor. Filialsiz lidlarni menejer ko‘rmaydi. Liddan yaratilgan o‘quvchi lidning filialiga tushadi.

Bosh sahifada menejer o‘z filiali davomati va lid ko‘rsatkichlarini ham ko‘radi.
