# StaffPlusPRO uchun 2026-yilgi yangi feature yo‘nalishi

**Tadqiqot sanasi:** 2026-10-16  
**Maqsad:** O‘zbekiston sog‘liqni saqlash va ta’lim muassasalarida StaffPlusPRO’ni oddiy davomat/HR tizimidan ajratadigan, real muammoni yechadigan va mavjud arxitekturaga mos yangi imkoniyatlarni aniqlash.

> Muhim cheklov: “O‘zbekistondagi hech bir mahsulotda yo‘q” degan mutlaq da’voni ochiq veb-manbalar bilan isbotlab bo‘lmaydi. Quyidagi xulosa faqat 2026-yil 16-oktabrda ko‘rib chiqilgan rasmiy mahsulot sahifalarida **ochiq e’lon qilingan** imkoniyatlarga asoslangan. Yopiq enterprise funksiyalar yoki hali e’lon qilinmagan roadmap bunga kirmaydi.

## Qisqa xulosa

StaffPlusPRO uchun eng kuchli yo‘nalish — yana bitta Face ID, GPS yoki umumiy AI chat emas. Bu imkoniyatlar mahalliy bozorda allaqachon ko‘p uchraydi. Tavsiya etiladigan asosiy yangi mahsulot:

## **SafeShift Intelligence — xavfsiz navbatchilik va qamrovni oldindan boshqarish**

Tizim kelgusi 24 soat, 7 kun va 30 kun uchun har bir post/bo‘limdagi navbatchilik xavfini oldindan ko‘rsatadi; yetishmovchilik sababini tushuntiradi; faqat malakasi, mavjudligi, dam olish oralig‘i va ish yuklamasi mos xodimlarni o‘rinbosar sifatida tavsiya qiladi; rahbar tasdiqlasa grafikni yangilaydi. Telegram orqali rahbarga “muammo + sabab + 2–3 xavfsiz yechim” yuboriladi.

Bu bitta ekran emas, StaffPlusPRO’da allaqachon mavjud bo‘lgan grafik, davomat, ta’til, smena almashish, payroll, terminal, GPS, mobil ilova va Telegram ma’lumotlarini birlashtiradigan yangi operatsion qatlamdir.

```mermaid
flowchart LR
    A[Grafik va post normasi] --> R[SafeShift Risk Engine]
    B[Ta’til, kasallik, smena almashish] --> R
    C[Real davomat va tarixiy no-show] --> R
    D[Malaka va sertifikatlar] --> R
    E[Minimal qamrov / ish yuklamasi] --> R
    R --> F{Qamrov xavfi bormi?}
    F -- Yo‘q --> G[Yashil: xavfsiz]
    F -- Ha --> H[Sababli ogohlantirish]
    H --> I[Mos o‘rinbosarlar reytingi]
    I --> J[Telegram va webda rahbar tasdig‘i]
    J --> K[Draft diff + audit]
    K --> L[Tasdiqlangandagina grafik yangilanadi]
```

## 1. StaffPlusPRO’ning hozirgi kuchli bazasi

Kod bazasi tekshiruvi StaffPlusPRO’da yangi modulni noldan emas, mavjud ma’lumot oqimlari ustiga qurish mumkinligini ko‘rsatadi:

- Face Match, Hikvision terminal, mobil GPS/geofence, live map va soxta GPS ogohlantirishlari;
- oddiy va 24/7 post grafiklari, kun almashadigan smenalar, tasdiqlash/versiyalash;
- ta’til, uzr, kasallik va smena almashish workflowlari;
- davomat, payroll, KPI/bonus/avans va audit;
- Telegram/push xabarlari;
- rahbarlar uchun read-only AI agent: xodim, davomat, grafik, payroll, ta’til va dashboard ma’lumotlarini o‘qiydi.

Asosiy dalil nuqtalari: [`src/app.module.ts`](../../src/app.module.ts), [`src/schedule-planning`](../../src/schedule-planning), [`src/shift-swaps`](../../src/shift-swaps), [`src/location`](../../src/location), [`src/payroll`](../../src/payroll) va frontenddagi [`app/api/agent/route.ts`](../../../maternity-ward-frontend/app/api/agent/route.ts).

Bu baza SafeShift’ning birinchi versiyasini katta tashqi platformaga bog‘lamasdan ishlab chiqishga imkon beradi.

## 2. Bozor nimani allaqachon taklif qilmoqda?

### Mahalliy bozor: “Face/GPS + jadval + payroll + Telegram” endi farqlovchi emas

| Rasmiy mahsulot | Ochiq e’lon qilingan imkoniyatlar | StaffPlusPRO uchun signal |
|---|---|---|
| [WorkPoint](https://workpoint.uz/en) | GPS+selfie davomat, live map, payroll, ichki chat, AI assistant; AI intizom va savdoni birga tahlil qilib tavsiya beradi | Oddiy Uzbek AI chat va “kim yaxshi/yomon” reytingi o‘zi noyob emas; StaffPlusPRO xodimni hukm qiluvchi scoring emas, xavfsiz operatsion qarorni ko‘rsatishi kerak |
| [OneWork](https://onework.uz/en) | Hikvision Face ID, GPS/geofence, offline sync, grafik, payroll, Telegram hisobotlari, learning center, AI savol-javob/anomaliya | Terminal, GPS, offline va AI xulosa mahalliy bozorda mavjud; yangi qiymat “ertangi smena ishlaydimi?” savoliga javob berishda |
| [OneWork Healthcare](https://onework.uz/en/industries/healthcare) | Kunduzgi/tungi navbatchilikni alohida hisoblash, bo‘limlar, Face ID va hisobot | Sog‘liqni saqlashga mos jadvalning o‘zi yetarli farqlovchi emas |
| [OneWork Education](https://onework.uz/en/industries/education) | Har o‘qituvchiga alohida grafik, Face ID, filiallar va Telegram hisobot | Ta’limda ham asosiy attendance avtomatizatsiyasi band bozor |
| [7HR](https://7hr.uz/?lang=en) | Biometrika/geofence, grafik, overtime, payroll/KPI, ta’til/avans/smena almashish, hujjatlar, recruiting, 1C/iiko/Telegram | Keng HR suite bilan “hamma modul bor” bo‘yicha raqobat qimmat va tez ko‘chiriladi |
| [Attendify](https://attendify.uz/) | Liveness, Face ID terminal/kamera, GPS, Telegram check-in, rotatsion grafik, payroll, leave va audit | Anti-spoofing va Telegram attendance ham mustaqil farqlovchi emas |

### Global bozor: navbatdagi bosqich — bashorat, qamrov va xavfsiz auto-scheduling

- [Deputy](https://www.deputy.com/features/scheduling-software) tabiiy til bilan draft grafik qurish, qamrov bo‘shlig‘ini oldindan ko‘rish, kvalifikatsiya va charchoq limitlarini guardrail sifatida ishlatish, teng soat taqsimoti hamda micro-scheduling’ni taklif qiladi. Muhim tamoyil: o‘zgarish “review before publish” holatida qoladi.
- [Microsoft Shifts auto-assign](https://learn.microsoft.com/en-us/microsoft-365/frontline/shifts-auto-assign-open-shifts?view=o365-worldwide) ochiq smenalarni ta’til, tarixiy grafik va cheklovlar asosida taqsimlaydi; maksimal kunlik/haftalik soat, ketma-ket kunlar va minimal dam olish oralig‘i kabi qoidalarni tekshiradi, natijani avval draft qiladi.
- [UKG Healthcare](https://www.ukg.com/sites/default/files/2023-09/HC0213-USv4_UKG-Healthcare-Solution-Guide_v2.pdf) ish yuklamasi intensivligini hisoblash, xavfsiz/teng taqsimot, sertifikatlangan xodimni kerakli xona va holatga qo‘yish, minimal staffing va adolatli overtime taqsimotini healthcare scheduling’ning markaziga qo‘yadi.
- [WHO WISN](https://www.who.int/tools/wisn) xodim ehtiyojini oddiy shtat soni bilan emas, faoliyat vaqti standartlariga bog‘langan real ish yuklamasi orqali hisoblash metodini beradi.

### Aniqlangan bo‘shliq

Ko‘rib chiqilgan mahalliy rasmiy sahifalarda quyidagi imkoniyatlarning birlashtirilgan ko‘rinishi ochiq reklama qilinmagan:

1. kelgusi smenadagi qamrov xavfini oldindan hisoblash;
2. malaka/sertifikat + dam olish + ish yuklamasi + ta’tilni bir vaqtda tekshirib o‘rinbosar tavsiya qilish;
3. tungi/hafta oxiri/overtime taqsimotining adolatliligini xodimga tushuntirish;
4. GPS signali uzilishi bilan haqiqiy ish joyidan ketishni bir xil deb qabul qilmaydigan, noaniqlikni ko‘rsatadigan dalillar timeline’i;
5. barcha tavsiyalarni Telegram’da rahbar tasdig‘i bilan draft sifatida bajarish.

Mutlaq yangilik alohida algoritmda emas, shu besh imkoniyatning O‘zbekiston ish jarayoni, Telegram va biometrik davomat bilan yagona, auditli oqimga birlashishidadir.

## 3. Ustuvor takliflar

### P1 — SafeShift Radar va “What-if” qamrov simulyatori

**Qiymati:** juda yuqori  
**Texnik murakkabligi:** o‘rta  
**Tavsiya:** birinchi MVP

Har bir post yoki bo‘lim uchun kelgusi davrda quyidagilarni ko‘rsatadi:

- kerakli va rejalashtirilgan odam/soat;
- risk: `yashil`, `sariq`, `qizil`;
- aniq sabab: ta’til, kasallik, tasdiqlanmagan smena, qayta-qayta no-show, qoplanmagan post, malaka mos emas, minimal dam olish buzilishi;
- “agar Nodira kasal bo‘lsa nima bo‘ladi?” yoki “ertangi kechki smenada kim yetishmaydi?” what-if simulyatsiyasi;
- 2–3 mos yechim: smena almashish, ochiq smena, boshqa bo‘limdan vaqtinchalik malakali xodim, rahbarning qo‘lda tanlovi;
- har tavsiyada “Nega shu xodim?” izohi.

**MVP algoritmi:** LLM emas, deterministik constraint engine. Dastlab mavjud grafik, lavozim/bo‘lim, ta’til, smena almashish, oxirgi davomat va ish soati bilan ishlaydi. AI faqat tabiiy tilda tushuntirish beradi. Keyin statistik no-show ehtimoli yoki ish yuklamasi forecast’i qo‘shiladi.

**Healthcare misoli:** “Ertaga 20:00–08:00 da Ona va bola postida 24 soatlik qamrovdan 8 soat xavf ostida. Sabab: 1 xodim kasallik ta’tilida, 1 xodim minimal dam olishga yetmaydi. Mos nomzodlar: A (malaka mos, 36 soat), B (malaka mos, 48 soat).”

**Education misoli:** “Ertaga 2-soatda matematika o‘qituvchisi yo‘q. Shu fan/maktab vakolatiga ega va o‘sha vaqtda bo‘sh 2 o‘qituvchi mavjud.”

### P2 — Raqamli malaka pasporti va shift eligibility

**Qiymati:** yuqori  
**Texnik murakkabligi:** o‘rta  
**Bog‘liqlik:** P1 tavsiyalarini xavfsiz qiladi

Har bir xodim uchun tekshirilgan kompetensiyalar:

- mutaxassislik/lavozim va ishlashi mumkin bo‘lgan postlar;
- sertifikat/litsenziya turi, berilgan va tugash sanasi;
- majburiy malaka oshirish;
- hujjatni kim tekshirgan va qachon;
- muddati tugashidan oldin xodim va rahbarga eslatma.

Grafik tizimi sertifikati tugagan yoki postga mos bo‘lmagan xodimni avtomatik joylashtirmaydi. Rahbar override qilsa, sabab va audit talab qilinadi. UKG rasmiy healthcare materialida xodimni skill set, certification, qualification va availability asosida joylashtirish xavfsiz staffing talabi sifatida berilgan.

### P3 — Fatigue & Fairness Ledger

**Qiymati:** yuqori, ayniqsa 24/7 muassasalarda  
**Texnik murakkabligi:** o‘rta

Tizim quyidagilarni ko‘radi:

- ketma-ket tungi smenalar;
- smenalar oralig‘idagi dam olish vaqti;
- ketma-ket ish kunlari;
- xodim kesimida tungi, bayram va overtime taqsimoti;
- bir xodimga ortiqcha, boshqasiga kam ish tushayotganini;
- qoidani buzadigan draftni tasdiqlashdan oldin ogohlantirish.

Xodim “Nega bu smena menga berildi?” javobini ko‘radi: malaka mos, o‘sha payt bo‘sh, minimal dam olish saqlangan, shu oy tungi smenasi guruh medianasidan oshmagan. Bu “qora quti” scoring emas, tekshiriladigan qoidalar ledger’i bo‘ladi.

[WHO](https://www.who.int/tools/occupational-hazards-in-health-sector/psycho-social-risks-mental-health) uzoq soatlar va smenali ishni tibbiyot xodimlaridagi stress/charchoq xavfi sifatida ko‘rsatadi; workloadni kamaytirish va grafikni yaxshilashni tashkiliy choralar qatoriga kiritadi. Deputy va UKG ham fatigue/fairness guardrail’larini scheduling funksiyasi sifatida ochiq ko‘rsatadi.

### P4 — Presence Confidence Timeline (privacy-safe)

**Qiymati:** o‘rta-yuqori  
**Texnik murakkabligi:** o‘rta-yuqori

Bugungi attendance tizimlarida “GPS signal yo‘q” ko‘pincha “xodim joyidan ketdi” degan noto‘g‘ri xulosaga olib keladi. Yangi timeline quyidagi dalillarni bir joyda ko‘rsatadi:

- Face ID terminal check-in/check-out;
- mobil GPS’ning oxirgi ishonchli nuqtasi va aniqligi;
- battery/network holati;
- kamera/terminal hodisasi;
- grafik va geofence;
- xodim izohi yoki rahbar tekshiruvi.

Holatlar: `Tasdiqlangan joyida`, `Signal vaqtincha yo‘q`, `Tekshiruv talab`, `Check-out tasdiqlangan`. Hech bir holat avtomatik jarima yoki intizomiy hukm chiqarmaydi.

Privacy dizayni: doimiy yo‘l tarixini yig‘ish emas; faqat smena paytidagi zarur status hodisalari, qisqa retention, rolga asoslangan kirish va xodimga ko‘rinadigan audit. Bu mavjud Live Map’ni “ko‘proq kuzatuv” emas, “kamroq noto‘g‘ri ayblov” tomonga rivojlantiradi.

### P5 — Telegram SafeOps Copilot

**Qiymati:** o‘rta  
**Texnik murakkabligi:** past-o‘rta, agar P1–P3 tayyor bo‘lsa

Rahbar Telegram’da:

- “Ertangi qizil postlar qaysi?”;
- “Ona va bola bo‘limiga malakali o‘rinbosar top”;
- “Bu hafta tungi smenalar adolatli taqsimlanganmi?”;
- “A xodim kasal bo‘lsa, qamrov nima bo‘ladi?”

deb so‘raydi. Bot avval faktlar va draft diff’ni ko‘rsatadi. `Tasdiqlash` bosilmaguncha grafik, payroll yoki intizomiy yozuvga o‘zgartirish kiritilmaydi. Umumiy AI chat mahalliy bozorda bor; StaffPlusPRO’dagi farq — SafeShift constraint engine’ga ulangan, izohli va auditli harakat qatlamidir.

## 4. Tavsiya etilgan MVP ko‘rinishi

```text
┌─────────────────────────────────────────────────────────────────────┐
│ SafeShift Radar                           17–23 oktabr · 7 kun      │
├─────────────────────────────────────────────────────────────────────┤
│ 🔴 2 kritik  🟡 4 ehtiyot  🟢 31 xavfsiz      [What-if simulyator]  │
├────────────────────────────┬────────────────────────────────────────┤
│ Ona va bola · Tungi post   │ 20:00–08:00                            │
│ QAMROV: 16/24 soat         │ Sabab                                 │
│ Risk: YUQORI               │ • 1 xodim kasallik ta’tilida          │
│                            │ • 1 nomzodda dam oralig‘i yetarli emas│
│                            │                                        │
│                            │ Xavfsiz nomzodlar                      │
│                            │ 1. D. Karimova · malaka mos · 36s     │
│                            │ 2. N. Aliyeva · malaka mos · 40s      │
│                            │                                        │
│                            │ [Draft yaratish] [Telegramga yuborish] │
└────────────────────────────┴────────────────────────────────────────┘
```

### Telegram karta

```text
🚨 ERTANGI NAVBATCHILIK XAVFI
Ona va bola · 20:00–08:00

Qamrov: 16/24 soat
Sabab: 1 kasallik, 1 dam olish qoidasi

Mos nomzodlar:
1) D. Karimova — malaka mos, 36 soat
2) N. Aliyeva — malaka mos, 40 soat

[1-ni draftga qo‘shish] [Boshqa nomzod] [Webda ochish]
```

## 5. Texnik yo‘l xaritasi

### 0-bosqich — qoidalar va data sifati (1–2 hafta)

- `CoverageRule`: post, vaqt oralig‘i, minimal odam/soat, majburiy lavozim/malaka;
- barcha mavjud grafik va smena vaqtlarini bir xil interval modelida tekshirish;
- “risk” bilan “davomat buzilishi”ni alohida saqlash;
- uch pilot bo‘lim uchun qoida katalogi.

### 1-bosqich — deterministik SafeShift MVP (3–5 hafta)

- 24 soat/7 kun qamrov kalkulyatori;
- ta’til, smena almashish va tasdiqlangan grafikni hisobga olish;
- qizil/sariq/yashil risk va sabablar;
- what-if simulyator;
- web dashboard + Telegram read-only alert;
- har natija uchun input snapshot va rule version audit.

### 2-bosqich — malaka pasporti va o‘rinbosar drafti (3–4 hafta)

- `EmployeeQualification`, `QualificationType`, `PostRequirement`;
- tugash sanasi va eslatmalar;
- eligible replacement ranking;
- rahbar tasdig‘i bilan schedule diff;
- rollback va ikki bosqichli tasdiq.

### 3-bosqich — fatigue/fairness va demand signal (4–6 hafta)

- ketma-ket smena/dam oralig‘i guardrail’lari;
- tungi/overtime taqsimoti dashboardi;
- healthcare uchun manual/CSV/API orqali workload signal;
- ta’lim uchun dars jadvali/soat yuklamasi signali;
- model monitoring, alert precision va override sabablari.

### 4-bosqich — SafeOps Copilot va Presence Timeline

- AI faqat mavjud risk engine natijasini tushuntiradi;
- barcha write action’lar preview → explicit approval → audit;
- GPS/terminal/kamera hodisalarining privacy-safe timeline’i;
- xodim e’tirozi va rahbar tekshiruvi workflowi.

## 6. Minimal data modeli

```text
CoverageRule
  hospitalId, departmentId/postId
  validFrom, validTo, timeWindow
  requiredHeadcount / requiredMinutes
  requiredQualificationIds[]
  ruleVersion, approvedBy

EmployeeQualification
  employeeId, qualificationTypeId
  validFrom, expiresAt
  verifiedBy, verifiedAt, documentRef

CoverageRiskSnapshot
  scopeId, startsAt, endsAt
  required, planned, qualifiedAvailable
  severity, reasonCodes[]
  inputHash, ruleVersion, calculatedAt

CoverageActionDraft
  riskSnapshotId
  proposedChanges[]
  explanation, createdBy
  status: DRAFT | APPROVED | REJECTED | APPLIED
  approvedBy, appliedAt
```

## 7. Xavflar va majburiy himoya choralari

### Biometrika va joylashuv

O‘zbekistonning [“Shaxsga doir ma’lumotlar to‘g‘risida”gi Qonuni](https://www.lex.uz/en/docs/-4396419?ONDATE=12.09.2026+02) yuz/anatomik xususiyatlarni biometrik ma’lumot deb belgilaydi va identifikatsiya maqsadidagi biometrik ishlov uchun, qonundagi istisnolardan tashqari, subyekt roziligini talab qiladi. Qonun maxfiylik, yaxlitlik va himoya choralarini ham talab qiladi. Shuning uchun:

- aniq consent versiyasi va qaytarib olish holati saqlansin;
- biometrik shablon, raw foto va GPS retention alohida siyosatga ega bo‘lsin;
- AI servisiga raw yuz/GPS yuborilmasin;
- kerakli minimal hodisalar va agregatlar ishlatilsin;
- tenant/role isolation va barcha ko‘rish/override amallari audit qilinsin.

### AI xatosi va adolatsizlik

[NIST AI RMF](https://www.nist.gov/itl/ai-risk-management-framework) AI uchun validity, safety, resilience, accountability, explainability, privacy va harmful bias boshqaruvini birga ko‘rishni tavsiya qiladi. [WHO AI governance](https://www.who.int/publications/i/item/9789240029200) esa sog‘liq sohasida inson nazorati, xavfsizlik, shaffoflik, javobgarlik va tenglikni asosiy tamoyil deb belgilaydi.

Shu sabab:

- AI xodimni “yaxshi/yomon”, “ishdan bo‘shatish kerak” deb baholamasin;
- no-show ehtimoli payroll yoki intizomiy jazo chiqarmasin;
- tavsiya sabab kodi, rule version va input vaqti bilan ko‘rsatilsin;
- rahbar qarori va xodim e’tirozi uchun aniq kanal bo‘lsin;
- MVP’da LLM schedule yaratmasin; u faqat deterministic engine natijasini tushuntirsin;
- barcha model/qoida o‘zgarishlari pilotda shadow mode’da o‘lchansin.

### Data yetishmasligi

- dastlab “AI forecast” deb sotmaslik; qoidaviy risk detection sifatida boshlash;
- kamida 8–12 haftalik sifatli tarix bo‘lmaguncha no-show prediction’ni yoqmaslik;
- hospital/education workload signali bo‘lmasa, minimal qamrovni rahbar qo‘lda belgilaydi;
- data yo‘q bo‘lsa tizim “noma’lum” desin, yashil status bermasin.

## 8. Pilot va muvaffaqiyat mezonlari

Pilot: bitta tug‘ruqxona bo‘limi + bitta maktab/ta’lim filiali, 6–8 hafta.

Asosiy metrikalar:

1. qoplanmay qolgan malakali post-minutlar soni;
2. qamrov bo‘shlig‘ini aniqlashdan to tasdiqlangan yechimgacha vaqt;
3. smena boshlanishidan 24 soat oldin aniqlangan xavflar ulushi;
4. muddati tugagan/mos bo‘lmagan malaka sabab bloklangan noto‘g‘ri tayinlovlar;
5. alert precision: rahbar “haqiqiy muammo” deb tasdiqlagan alertlar ulushi;
6. tungi/overtime yukining xodimlar o‘rtasidagi tafovuti;
7. AI/draft tavsiyalarining qabul, tahrir va rad sabablari;
8. noto‘g‘ri GPS “ketdi” ogohlantirishlarining kamayishi.

Xodimlarning “productivity score”i, yuz/GPS asosidagi “ishonchlilik balli” yoki avtomatik intizomiy jazo muvaffaqiyat metrikasi bo‘lmasligi kerak.

## 9. Yakuniy ustuvorlik

| Tartib | Feature | Nega hozir? | Qaror |
|---:|---|---|---|
| 1 | SafeShift Radar + what-if | Mavjud grafik/ta’til/davomat ma’lumotidan tez qiymat beradi, mahalliy bozorda ochiq ko‘rinmaydi | **Darhol MVP** |
| 2 | Malaka pasporti + shift eligibility | Healthcare/education’da “odam bor” emas, “mos odam bor” muhim | **P1 bilan parallel foundation** |
| 3 | Fatigue & Fairness Ledger | 24/7 postlarda xavfsizlik va xodim ishonchini oshiradi | **Keyingi release** |
| 4 | Presence Confidence Timeline | Live Map’dagi signal uzilishi/noto‘g‘ri xulosalarni kamaytiradi | **Texnik pilot** |
| 5 | Telegram SafeOps Copilot | Tayyor engine’ni rahbar uchun tez va qulay qiladi | **Engine’dan keyin** |

### Bitta jumlalik mahsulot pozitsiyasi

> **StaffPlusPRO faqat kim kelganini ko‘rsatmaydi — ertangi smenada qayerda xavf paydo bo‘lishini oldindan aytadi va malakali, dam olgan xodim bilan xavfsiz yechimni rahbar tasdig‘iga tayyorlaydi.**

## Manbalar

Faqat birlamchi/rasmiy manbalar ishlatildi:

- [WorkPoint — rasmiy mahsulot sahifasi](https://workpoint.uz/en)
- [OneWork — rasmiy mahsulot sahifasi](https://onework.uz/en)
- [OneWork Healthcare](https://onework.uz/en/industries/healthcare)
- [OneWork Education](https://onework.uz/en/industries/education)
- [7HR — rasmiy mahsulot sahifasi](https://7hr.uz/?lang=en)
- [Attendify — rasmiy mahsulot sahifasi](https://attendify.uz/)
- [Deputy scheduling — rasmiy mahsulot sahifasi](https://www.deputy.com/features/scheduling-software)
- [Microsoft Shifts — auto-assign open shifts](https://learn.microsoft.com/en-us/microsoft-365/frontline/shifts-auto-assign-open-shifts?view=o365-worldwide)
- [UKG Healthcare Solutions — rasmiy guide](https://www.ukg.com/sites/default/files/2023-09/HC0213-USv4_UKG-Healthcare-Solution-Guide_v2.pdf)
- [WHO — Workload Indicators of Staffing Need](https://www.who.int/tools/wisn)
- [WHO — health-worker psychosocial risks and fatigue](https://www.who.int/tools/occupational-hazards-in-health-sector/psycho-social-risks-mental-health)
- [WHO — Ethics and governance of AI for health](https://www.who.int/publications/i/item/9789240029200)
- [NIST — AI Risk Management Framework](https://www.nist.gov/itl/ai-risk-management-framework)
- [LexUZ — “Shaxsga doir ma’lumotlar to‘g‘risida”gi Qonun](https://www.lex.uz/en/docs/-4396419?ONDATE=12.09.2026+02)
