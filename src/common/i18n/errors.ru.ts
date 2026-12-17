/**
 * Backend xato matnlari tarjimasi. Kalit — kodda yozilgan o'zbekcha matn,
 * qiymat — ruscha. Kirillcha o'zbekchadan avtomatik yasaladi.
 * Yangi xato qo'shilsa: ~/tools/errscan.js bilan topib, shu yerga qo'shing
 * (qo'shilmasa — o'zbekcha ko'rinadi, ishlash buzilmaydi).
 */
export const ERRORS_RU: Record<string, string> = {
  // konstantalar orqali ishlatiladiganlar (skaner ko'rmaydi)
  "Login yoki parol noto'g'ri": 'Неверный логин или пароль',
  'Tasdiqlash vaqti tugadi. Login va parolni qaytadan kiriting.':
    'Время подтверждения истекло. Введите логин и пароль заново.',
  "Kod noto'g'ri yoki eskirgan": 'Неверный или устаревший код',
  'Ikki bosqichli kirish sozlanmagan': 'Двухэтапный вход не настроен',
  "Kod 6 ta raqamdan iborat bo'lishi kerak": 'Код должен состоять из 6 цифр',
  "Joylashuv aniqligi yetarli emas (±75m dan yaxshi bo'lishi kerak). Ochiq joyga chiqib qayta urinib ko'ring yoki nuqtani xaritadan tanlang.":
    'Недостаточная точность местоположения (должна быть лучше ±75 м). Выйдите на открытое место и повторите попытку или выберите точку на карте.',
  'Ichki server xatosi': 'Внутренняя ошибка сервера',
  'Kirish vaqti saqlangan chiqishdan keyin. Davomatni haqiqiy dalillar bilan tekshiring':
    'Время входа позже сохранённого времени ухода. Проверьте посещаемость по реальным данным',
  'Bu foydalanuvchi uchun xodim profili topilmadi':
    'Профиль сотрудника для этого пользователя не найден',
  'Hodim topilmadi': 'Сотрудник не найден',
  "Kelish vaqti noto'g'ri": 'Неверное время прихода',
  "Kelish vaqti kelajakda bo'lishi mumkin emas":
    'Время прихода не может быть в будущем',
  "Kelish vaqti chiqish vaqtidan keyin bo'lishi mumkin emas":
    'Время прихода не может быть позже времени ухода',
  'Xodim topilmadi': 'Сотрудник не найден',
  'Xodim profili topilmadi': 'Профиль сотрудника не найден',
  "Tashkilot to'lovlarini kechiktirdi, davomat yozilmayapti":
    'Организация просрочила оплату, посещаемость не записывается',
  "Joylashuv aniqlanmadi. Telefoningizda GPS (joylashuv) ruxsatini yoqib, qaytadan urinib ko'ring.":
    'Не удалось определить местоположение. Включите доступ к геолокации (GPS) на телефоне и повторите попытку.',
  "Telefoningizda soxta joylashuv (Fake GPS) ilovasi yoqilgan. Uni o'chirib, qayta urinib ko'ring. Rahbariyatga xabar yuborildi.":
    'На телефоне включено приложение для подмены местоположения (Fake GPS). Отключите его и повторите попытку. Руководству отправлено уведомление.',
  'Bugun hali kelish qayd etilmagan. Holat yangilandi — avval kelishni belgilang.':
    'Сегодня приход ещё не отмечен. Статус обновлён — сначала отметьте приход.',
  "Ish joyingizning GPS hududi hali belgilanmagan, shuning uchun ilovadan kelishni belgilab bo'lmaydi. Rahbariyatga murojaat qiling: Sozlamalar → Joylashuv bo'limida asosiy bino yoki ish joyi belgilanishi kerak.":
    'GPS-зона вашего рабочего места ещё не задана, поэтому отметить приход из приложения нельзя. Обратитесь к руководству: в разделе Настройки → Местоположение нужно указать основное здание или рабочее место.',
  'Check-in uchun selfie kerak. Kamerani yoqib, suratga tushing va qaytadan yuboring.':
    'Для отметки прихода нужно селфи. Включите камеру, сделайте снимок и отправьте снова.',
  "Ketishni tasdiqlash uchun yuz tekshiruvi kerak. Kamerani yoqib, qaytadan urinib ko'ring.":
    'Для подтверждения ухода нужна проверка лица. Включите камеру и повторите попытку.',
  'Bugun uchun davomat allaqachon yakunlangan':
    'Посещаемость за сегодня уже закрыта',
  'Bugungi ish kuni allaqachon yakunlangan':
    'Сегодняшний рабочий день уже завершён',
  'Bugun uchun kechikish xabari allaqachon yuborilgan':
    'Сообщение об опоздании на сегодня уже отправлено',
  "Faqat ko'rib chiqilmagan xabarni bekor qilish mumkin":
    'Отменить можно только нерассмотренное сообщение',
  'Xabar topilmadi': 'Сообщение не найдено',
  'Xodim xabarni bekor qilgan': 'Сотрудник отменил сообщение',
  "Xabar allaqachon ko'rib chiqilgan": 'Сообщение уже рассмотрено',
  'Sahifa 1–100000, limit 1–100 oralig‘ida bo‘lishi kerak':
    'Страница должна быть в диапазоне 1–100000, лимит — 1–100',
  'Qidiruv 100 belgidan oshmasin; IP manzilni tekshiring':
    'Поиск не длиннее 100 символов; проверьте IP-адрес',
  'Vaqt ISO formatida va vaqt zonasi bilan yuborilishi kerak':
    'Время нужно отправлять в формате ISO с часовым поясом',
  'Sana oralig‘i noto‘g‘ri': 'Неверный диапазон дат',
  'Kamida 7 kunlik butun son kiriting': 'Введите целое число не меньше 7 дней',
  'Mobil ilova hozircha faqat xodimlar uchun. Rahbarlar veb-saytdan foydalanadi.':
    'Мобильное приложение пока только для сотрудников. Руководители пользуются веб-сайтом.',
  'Bearer token talab qilinadi': 'Требуется Bearer-токен',
  'Rasm fayli yuklanmadi': 'Файл изображения не загружен',
  'Sessiya muddati tugadi, login va parol bilan qayta kiring':
    'Сессия истекла, войдите снова с логином и паролем',
  'Hisob faol emas': 'Аккаунт неактивен',
  'Mobil ilova hozircha faqat xodimlar uchun':
    'Мобильное приложение пока только для сотрудников',
  'Hisob bloklangan': 'Аккаунт заблокирован',
  "Joriy parol noto'g'ri": 'Текущий пароль неверный',
  'Bu username band': 'Это имя пользователя занято',
  "SUPER_ADMIN yagona hisob bo'ladi va bu sahifadan yaratilmaydi":
    'SUPER_ADMIN — единственный аккаунт, и на этой странице он не создаётся',
  'Bu rol uchun muassasa tanlash shart':
    'Для этой роли нужно выбрать учреждение',
  'Platforma roli muassasa yoki xodimga biriktirilmaydi':
    'Роль уровня платформы не привязывается к учреждению или сотруднику',
  "Xodim va bo'lim boshlig'i roli mavjud xodimga biriktirilishi shart":
    'Роли «Сотрудник» и «Руководитель отдела» должны быть привязаны к существующему сотруднику',
  'Muassasa topilmadi': 'Учреждение не найдено',
  'Tanlangan xodim ushbu muassasaga tegishli emas':
    'Выбранный сотрудник не относится к этому учреждению',
  'Tanlangan xodimda allaqachon login hisobi mavjud':
    'У выбранного сотрудника уже есть аккаунт для входа',
  'Tanlangan xodimga boshqa login hisobi biriktirib bo‘lindi':
    'К выбранному сотруднику уже привязан другой аккаунт',
  'Foydalanuvchi topilmadi': 'Пользователь не найден',
  "Bu email boshqa foydalanuvchida ro'yxatdan o'tgan":
    'Этот email уже зарегистрирован у другого пользователя',
  'Avval email kiriting': 'Сначала укажите email',
  'Email allaqachon tasdiqlangan': 'Email уже подтверждён',
  "Kod muddati o'tgan — qaytadan so'rang":
    'Срок действия кода истёк — запросите снова',
  "Urinishlar soni tugadi — qaytadan so'rang":
    'Попытки закончились — запросите снова',
  "Kod noto'g'ri": 'Неверный код',
  "Havola yaroqsiz yoki muddati o'tgan": 'Ссылка недействительна или устарела',
  "Kod noto'g'ri yoki muddati o'tgan": 'Код неверный или устарел',
  "Urinishlar soni tugadi. Yangi kod so'rang.":
    'Попытки закончились. Запросите новый код.',
  "Muassasa identifikatori noto'g'ri": 'Неверный идентификатор учреждения',
  "Xodim identifikatori noto'g'ri": 'Неверный идентификатор сотрудника',
  "Email manzil noto'g'ri formatda": 'Неверный формат email',
  "Ism 1–80 belgi bo'lishi kerak": 'Имя должно содержать 1–80 символов',
  "Telefon raqam noto'g'ri": 'Неверный номер телефона',
  "Kod 6 xonali bo'lishi kerak": 'Код должен состоять из 6 цифр',
  'Token yaroqsiz': 'Недействительный токен',
  'Sessiya parol o‘zgargani uchun tugatilgan':
    'Сессия завершена, так как пароль был изменён',
  'Token yaroqsiz yoki muddati tugagan': 'Токен недействителен или устарел',
  'Hisobingiz birorta muassasaga biriktirilmagan. Administratorga murojaat qiling.':
    'Ваш аккаунт не привязан ни к одному учреждению. Обратитесь к администратору.',
  "Muassasa bloklangan — faqat ko'rish rejimi. Davom etish uchun to'lovni amalga oshiring.":
    'Учреждение заблокировано — только режим просмотра. Чтобы продолжить, произведите оплату.',
  "Bu amal uchun ruxsatingiz yo'q": 'У вас нет прав на это действие',
  "Bu amalni bajarish uchun ruxsat yo'q":
    'Нет прав на выполнение этого действия',
  'Sizga hali birorta muassasa biriktirilmagan':
    'Вам пока не назначено ни одно учреждение',
  'Sizga tanlangan muassasaga kirish huquqi berilmagan':
    'У вас нет доступа к выбранному учреждению',
  "Avval ishlamoqchi bo'lgan muassasani tanlang":
    'Сначала выберите учреждение, в котором хотите работать',
  'Faqat rasm fayli yuklash mumkin (JPG, PNG, WEBP)':
    'Можно загружать только изображения (JPG, PNG, WEBP)',
  'Faqat Excel (.xlsx) yoki CSV fayl': 'Только файл Excel (.xlsx) или CSV',
  'KPI bonusi uchun amaldagi KPI nizomi yoki mezon versiyasi kerak':
    'Для KPI-бонуса нужен действующий регламент KPI или версия критерия',
  'Overtime to‘lovi uchun jalb qilish asosi/rozilik hujjati va vaqt hisobi dalili kerak':
    'Для оплаты сверхурочных нужно основание/согласие на привлечение и подтверждение учёта времени',
  '12 soatlik smenada overtimega yo‘l qo‘yilmaydi; yozuvni tekshiring':
    'При 12-часовой смене сверхурочная работа не допускается; проверьте запись',
  'Overtime stavkasini hisoblash uchun tasdiqlangan grafik topilmadi':
    'Для расчёта ставки сверхурочных не найден утверждённый график',
  'Tasdiqlash uchun overtime vaqti topilmadi':
    'Сверхурочное время для подтверждения не найдено',
  'Jarima ishi topilmadi': 'Дело о штрафе не найдено',
  'Bu ish uchun tushuntirish qabul qilinmaydi':
    'Для этого дела объяснение не принимается',
  'Jarima buyrug‘i topilmadi': 'Приказ о штрафе не найден',
  'Bu buyruq tanishtirish uchun ochiq emas':
    'Этот приказ не открыт для ознакомления',
  'Hisob-kitob yozuvi topilmadi': 'Запись расчёта не найдена',
  'Bu yozuv bo‘yicha qaror allaqachon berilgan':
    'По этой записи решение уже принято',
  'Shartli KPI mezoni bajarilgan bo‘lsa hisoblangan summa o‘zgartirilmaydi; mezon xato bo‘lsa dalil bilan rad eting':
    'Если условный критерий KPI выполнен, рассчитанная сумма не меняется; если критерий ошибочен — отклоните с обоснованием',
  'Overtime to‘lovi qonuniy minimal hisoblangan summadan kamaytirilmaydi':
    'Оплату сверхурочных нельзя уменьшить ниже законного минимума',
  'Ushlanma dastlab taklif qilingan summadan oshirilmaydi':
    'Удержание нельзя увеличить сверх изначально предложенной суммы',
  'Avval xodim tushuntirishi yoki tushuntirishdan bosh tortish dalolatnomasi kerak':
    'Сначала нужно объяснение сотрудника или акт об отказе от объяснения',
  'Tushuntirishdan bosh tortish dalolatnomasi raqami majburiy':
    'Номер акта об отказе от объяснения обязателен',
  'Intizomiy jarima uchun buyruq raqami va sanasi majburiy':
    'Для дисциплинарного взыскания обязательны номер и дата приказа',
  '30% dan yuqori jarima uchun ichki mehnat tartibi bandi kerak':
    'Для штрафа выше 30% нужен пункт правил внутреннего трудового распорядка',
  'Avans bazaviy oylikdan yuqori bo‘lishi mumkin emas':
    'Аванс не может превышать базовый оклад',
  'Avans faqat joriy yoki keyingi oy uchun so‘raladi':
    'Аванс можно запросить только за текущий или следующий месяц',
  'Bu oy uchun avans so‘rovingiz ko‘rib chiqilmoqda':
    'Ваша заявка на аванс за этот месяц на рассмотрении',
  'Oy davomidagi avanslar jami bazaviy oylikdan oshmasligi kerak':
    'Сумма авансов за месяц не должна превышать базовый оклад',
  'Avans so‘rovi topilmadi': 'Заявка на аванс не найдена',
  'Bu avans so‘rovi allaqachon ko‘rib chiqilgan':
    'Эта заявка на аванс уже рассмотрена',
  'Tasdiqlangan avans bazaviy oylikdan yuqori bo‘lishi mumkin emas':
    'Утверждённый аванс не может превышать базовый оклад',
  'Avans topilmadi': 'Аванс не найден',
  'Faqat tasdiqlangan avans to‘landi deb belgilanadi':
    'Оплаченным можно отметить только утверждённый аванс',
  'To‘lov tasdiqlangan avansdan oshmasligi kerak':
    'Выплата не должна превышать утверждённый аванс',
  'Faqat ko‘rib chiqilmagan so‘rovni bekor qilish mumkin':
    'Отменить можно только нерассмотренную заявку',
  "Bo'lim topilmadi": 'Отдел не найден',
  'Muassasani tanlang (targetHospitalId)':
    'Выберите учреждение (targetHospitalId)',
  "Bu kod bilan bo'lim mavjud": 'Отдел с таким кодом уже существует',
  "Bo'limda hodimlar bor, o'chirib bo'lmaydi":
    'В отделе есть сотрудники, удалить нельзя',
  "Didox integratsiyasi hali sozlanmagan (DIDOX_API_BASE_URL yo'q)":
    'Интеграция с Didox ещё не настроена (нет DIDOX_API_BASE_URL)',
  "Didox'dan challenge (authId) olib bo'lmadi":
    'Не удалось получить challenge (authId) от Didox',
  'Didox javobida authId topilmadi': 'В ответе Didox не найден authId',
  "Didox'da ro'yxatdan o'tkazib bo'lmadi":
    'Не удалось зарегистрироваться в Didox',
  "Didox'ga kirib bo'lmadi (login)": 'Не удалось войти в Didox (логин)',
  'Didox javobida token topilmadi': 'В ответе Didox не найден токен',
  'Bu shifoxona uchun Didox ulanishi topilmadi':
    'Подключение Didox для этой больницы не найдено',
  'hospitalId aniqlanmadi': 'Не удалось определить hospitalId',
  "mobile +998XXXXXXXXX formatida bo'lishi kerak":
    'mobile должен быть в формате +998XXXXXXXXX',
  "Email noto'g'ri formatda": 'Неверный формат email',
  'Rasm yuklanmadi': 'Изображение не загружено',
  'Bu Employee ID allaqachon mavjud': 'Такой Employee ID уже существует',
  'Lavozim topilmadi': 'Должность не найдена',
  'Bu username band, iltimos boshqasini kiriting.':
    'Это имя пользователя занято, введите другое.',
  '10 xonali Terminal ID yaratilmadi, qayta urinib ko‘ring':
    'Не удалось создать 10-значный ID терминала, попробуйте ещё раз',
  "JSHSHIR 14 ta raqamdan iborat bo'lishi kerak":
    'ПИНФЛ должен состоять из 14 цифр',
  'Arxivdagi xodim topilmadi': 'Сотрудник в архиве не найден',
  'Tanlangan xodimlardan biri bu muassasaga tegishli emas':
    'Один из выбранных сотрудников не относится к этому учреждению',
  'Kamera topilmadi': 'Камера не найдена',
  'Kamera uchun stream sozlanmagan. streamPath yoki (cameraIndexCode + deviceSerial) kerak.':
    'Для камеры не настроен поток. Нужен streamPath или (cameraIndexCode + deviceSerial).',
  'HikConnect sozlanmagan.': 'HikConnect не настроен.',
  "MEDIAMTX_HLS_HOST sozlanmagan. VPS da MediaMTX o'rnatilganmi?":
    'MEDIAMTX_HLS_HOST не настроен. Установлен ли MediaMTX на VPS?',
  'Shifoxona aniqlanmadi': 'Больница не определена',
  'Bu muassasaga ruxsat yo‘q': 'Нет доступа к этому учреждению',
  "Bu shifoxonaga ruxsatingiz yo'q": 'У вас нет доступа к этой больнице',
  'Terminal muassasaga biriktirilmagan': 'Терминал не привязан к учреждению',
  'Xodim bu terminal muassasasiga tegishli emas':
    'Сотрудник не относится к учреждению этого терминала',
  'Rasmni o‘qib bo‘lmadi. JPG yoki PNG formatidagi aniq suratni qayta yuklang.':
    'Не удалось прочитать изображение. Загрузите чёткий снимок в формате JPG или PNG.',
  'Rasmni tahlil qilib bo‘lmadi. Yuz aniq ko‘rinadigan boshqa JPG yoki PNG suratni yuklang.':
    'Не удалось проанализировать изображение. Загрузите другой снимок JPG или PNG, где хорошо видно лицо.',
  'Sana noto‘g‘ri': 'Неверная дата',
  'Terminal topilmadi': 'Терминал не найден',
  'Bu terminalda boshqa amal bajarilmoqda — birozdan so‘ng urinib ko‘ring':
    'На этом терминале выполняется другая операция — попробуйте чуть позже',
  'Noma’lum tuzatish turi': 'Неизвестный тип исправления',
  'Vaqt oralig‘i noto‘g‘ri': 'Неверный интервал времени',
  "Joylashuv aniqligi yetarli emas (±75m dan yaxshi bo'lishi kerak). Ochiq joyga chiqib qayta urinib ko'ring.":
    'Недостаточная точность местоположения (должна быть лучше ±75 м). Выйдите на открытое место и повторите попытку.',
  'Sizga bu shifoxonaga kirish huquqi berilmagan':
    'У вас нет доступа к этой больнице',
  'Sizga bu shifoxonani tahrirlash huquqi berilmagan':
    'У вас нет прав на редактирование этой больницы',
  'Sizga bu muassasani boshqarish huquqi berilmagan':
    'У вас нет прав на управление этим учреждением',
  "Shifoxona nomi bo'sh bo'lishi mumkin emas":
    'Название больницы не может быть пустым',
  'Logotip fayli yuklanmadi': 'Файл логотипа не загружен',
  "Tug'ruq xona topilmadi": 'Родильный зал не найден',
  "Bu kod bilan tug'ruq xona allaqachon mavjud":
    'Родильный зал с таким кодом уже существует',
  'Grafik rejalashtirish rejimi noto‘g‘ri':
    'Неверный режим планирования графика',
  'Bu username allaqachon mavjud': 'Такое имя пользователя уже существует',
  'Bosh vrach topilmadi': 'Главврач не найден',
  "Radius 50 – 2000 metr oralig'ida bo'lishi kerak":
    'Радиус должен быть в пределах 50 – 2000 метров',
  'Faqat ASSISTANT_ADMIN roli shifoxonaga biriktirilishi mumkin':
    'К больнице можно привязать только роль ASSISTANT_ADMIN',
  "Tugash sanasi boshlanish sanasidan oldin bo'lishi mumkin emas":
    'Дата окончания не может быть раньше даты начала',
  "Ta'til 365 kundan oshmasligi kerak": 'Отпуск не должен превышать 365 дней',
  "Ta'til so'rovi topilmadi": 'Заявка на отпуск не найдена',
  "Ruxsat yo'q": 'Нет доступа',
  "Tasdiqlangan ta'tilni bekor qilish uchun bosh vrachga murojaat qiling":
    'Чтобы отменить утверждённый отпуск, обратитесь к главврачу',
  "So'rov allaqachon bekor qilingan": 'Заявка уже отменена',
  "Faqat APPROVED so'rovni qaytarish mumkin":
    'Вернуть можно только заявку APPROVED',
  'Notification topilmadi': 'Уведомление не найдено',
  'Bu bildirishnoma sizga biriktirilgan muassasaga tegishli emas':
    'Это уведомление не относится к вашему учреждению',
  'Bu xabar sizga tegishli emas': 'Это сообщение не относится к вам',
  'Xabar faqat sizga biriktirilgan muassasalarga yuboriladi':
    'Сообщение отправляется только в назначенные вам учреждения',
  'Sana YYYY-MM-DD formatida': 'Дата в формате YYYY-MM-DD',
  'Kamida bitta xodimni tanlang': 'Выберите хотя бы одного сотрудника',
  'Sana formati noto‘g‘ri': 'Неверный формат даты',
  'Smenani tanlang': 'Выберите смену',
  'Muassasa tanlanmagan': 'Учреждение не выбрано',
  'Post rejali muassasada bo‘sh smena kimning o‘rniga ekanini tanlang':
    'В учреждении с планом постов выберите, кого заменяет свободная смена',
  'O‘rniga chiqiladigan xodim tanlangan bo‘limda emas':
    'Заменяемый сотрудник не входит в выбранный отдел',
  'Xodimning shu kun uchun tasdiqlangan post rejada ish smenasi yo‘q':
    'У сотрудника нет рабочей смены в утверждённом плане постов на этот день',
  'Bu smena allaqachon boshqa xodimga o‘tkazilgan':
    'Эта смена уже передана другому сотруднику',
  'O‘tgan kun uchun e’lon qilib bo‘lmaydi': 'Нельзя объявить на прошедший день',
  'Bu smena allaqachon tugagan': 'Эта смена уже закончилась',
  'Bo‘lim topilmadi': 'Отдел не найден',
  'Smena topilmadi': 'Смена не найдена',
  'Bu smena allaqachon birjaga chiqarilgan':
    'Эта смена уже выставлена на биржу',
  'Tanlangan xodimlar shu bo‘limda topilmadi':
    'Выбранные сотрудники не найдены в этом отделе',
  'Bo‘sh smena topilmadi': 'Свободная смена не найдена',
  'Bo‘sh smena allaqachon yopilgan': 'Свободная смена уже закрыта',
  'Hali hech kim bu smenani olmagan': 'Эту смену ещё никто не взял',
  'Bu smena allaqachon ko‘rib chiqilgan': 'Эта смена уже рассмотрена',
  'Tasdiqlash uchun web panel orqali kiring':
    'Для подтверждения войдите через веб-панель',
  'Bu taklif sizga yuborilmagan': 'Это предложение было отправлено не вам',
  'Siz bu taklifni rad etgansiz': 'Вы отклонили это предложение',
  'Siz bu smenani allaqachon olgansiz': 'Вы уже взяли эту смену',
  'Bu smenani boshqa hamkasb oldi': 'Эту смену взял другой коллега',
  'Taklif allaqachon yopilgan': 'Предложение уже закрыто',
  'Avval muassasani tanlang': 'Сначала выберите учреждение',
  "Davr YYYY-MM ko'rinishida bo'lishi kerak":
    'Период должен быть в формате YYYY-MM',
  'Kasalxona topilmadi': 'Больница не найдена',
  "Davr noto'g'ri: YYYY-MM ko'rinishida bo'lishi kerak":
    'Неверный период: должен быть в формате YYYY-MM',
  "To'lov topilmadi": 'Платёж не найден',
  "Davomatda kirish qaydi yo'q kunlar bor. Maosh hisoblashdan oldin haqiqiy ma'lumotlar bilan tekshiring":
    'В посещаемости есть дни без отметки входа. Перед расчётом зарплаты проверьте их по реальным данным',
  "Oy yoki yil noto'g'ri": 'Неверный месяц или год',
  'Qo‘l bonus/kesimi o‘rniga sabab va tasdiq auditi bo‘lgan KPI, mukofot yoki qonuniy ushlanma workflowidan foydalaning':
    'Вместо ручного бонуса/удержания используйте процесс KPI, премии или законного удержания с указанием причины и аудитом подтверждения',
  'Maosh yozuvi topilmadi': 'Запись о зарплате не найдена',
  'Faqat DRAFT holatdagilarni tasdiqlash mumkin':
    'Утвердить можно только записи в статусе DRAFT',
  "Faqat tasdiqlangan maoshni to'langan deb belgilash mumkin":
    'Отметить выплаченной можно только утверждённую зарплату',
  "Kirish qaydi yo'q davomat tekshirilmaguncha maoshni tasdiqlab bo'lmaydi":
    'Нельзя утвердить зарплату, пока не проверена посещаемость без отметки входа',
  'Bu lavozim mavjud': 'Такая должность уже существует',
  'Obuna topilmadi': 'Подписка не найдена',
  'Kunlik post qamrovi 1–1440 daqiqa oralig‘ida bo‘lishi kerak':
    'Дневное покрытие поста должно быть в пределах 1–1440 минут',
  'Haftalik qamrov Yakshanbadan Shanbagacha 7 ta 0–1440 daqiqalik qiymatdan iborat bo‘lishi kerak':
    'Недельное покрытие должно состоять из 7 значений от 0 до 1440 минут (с воскресенья по субботу)',
  'Haftalik qamrovda kamida bitta ish kuni bo‘lishi kerak':
    'В недельном покрытии должен быть хотя бы один рабочий день',
  'Smena boshlanish va tugash vaqti noto‘g‘ri':
    'Неверное время начала и окончания смены',
  'Ish smenasida vaqtlar majburiy': 'Для рабочей смены время обязательно',
  'isActive boolean bo‘lishi kerak': 'isActive должен быть boolean',
  'Rad etish sababini kiriting': 'Укажите причину отклонения',
  'Qayta tahrirlash sababini kiriting':
    'Укажите причину повторного редактирования',
  'accept boolean bo‘lishi kerak': 'accept должен быть boolean',
  'O‘tib ketgan smenani o‘zgartirib bo‘lmaydi':
    'Прошедшую смену изменить нельзя',
  'Post topilmadi': 'Пост не найден',
  'Bu postda grafik tarixi mavjud. Uni o‘chirish o‘rniga arxivlang.':
    'У этого поста есть история графиков. Вместо удаления переведите его в архив.',
  'Bo‘lim tanlangan muassasaga tegishli emas yoki topilmadi':
    'Отдел не относится к выбранному учреждению или не найден',
  'Bu post kodi allaqachon mavjud': 'Пост с таким кодом уже существует',
  'Faol post tanlangan muassasaga tegishli emas yoki topilmadi':
    'Активный пост не относится к выбранному учреждению или не найден',
  'Bu post va oy uchun yakunlanmagan reja allaqachon mavjud':
    'Для этого поста и месяца уже есть незавершённый план',
  'Tasdiqlangan grafik mavjud. O‘zgarish uchun smena almashtirish yoki o‘rnini bosish so‘rovidan foydalaning':
    'Утверждённый график уже есть. Для изменений используйте заявку на обмен или замену смены',
  'Oylik grafik topilmadi': 'Месячный график не найден',
  'Faqat qoralama grafik kataklarini tahrirlash mumkin':
    'Редактировать можно только ячейки черновика графика',
  'Bitta grafikda yozuvlar soni 2000 dan oshmasin':
    'В одном графике не более 2000 записей',
  'Xodimlardan biri post bo‘limiga yoki tanlangan muassasaga tegishli emas':
    'Один из сотрудников не относится к отделу поста или к выбранному учреждению',
  'Smenalardan biri tanlangan muassasaga tegishli emas':
    'Одна из смен не относится к выбранному учреждению',
  'Grafik sanasi tanlangan oy yoki oy boshidagi tungi smenaga mos emas':
    'Дата графика не соответствует выбранному месяцу или ночной смене в начале месяца',
  'Ish kunida smena, boshlanish va tugash vaqti majburiy':
    'В рабочий день смена, время начала и окончания обязательны',
  'Smena davomiyligi 0 dan katta va 24 soatdan oshmagan bo‘lishi kerak':
    'Продолжительность смены должна быть больше 0 и не более 24 часов',
  'Smena boshlanish sanasi grafik sanasiga mos emas':
    'Дата начала смены не соответствует дате графика',
  'Bir xodim bitta reja ichida ham post xodimi, ham postdan tashqari bo‘la olmaydi':
    'Сотрудник не может в одном плане быть и сотрудником поста, и вне поста',
  'Bir xodimga bir kunda bittadan ortiq grafik katagi berilmaydi':
    'Сотруднику нельзя назначить больше одной ячейки графика в день',
  'Grafik boshqa foydalanuvchi tomonidan o‘zgartirilgan yoki endi qoralama emas. Sahifani yangilab, qayta urinib ko‘ring.':
    'График изменён другим пользователем или больше не является черновиком. Обновите страницу и повторите попытку.',
  'Xodimga boshqa post grafigida shu kun uchun smena biriktirilgan':
    'У сотрудника на этот день уже есть смена в графике другого поста',
  'Faqat qoralama grafik yuboriladi': 'Отправить можно только черновик графика',
  'Faqat tasdiqlashga yuborilgan grafik tasdiqlanadi':
    'Утвердить можно только график, отправленный на утверждение',
  'Faqat tasdiqlangan grafik qayta tahrirlashga ochiladi':
    'Для повторного редактирования открывается только утверждённый график',
  'Boshlangan yoki o‘tgan oy grafigini qayta ochib bo‘lmaydi':
    'График начавшегося или прошедшего месяца нельзя открыть повторно',
  'Grafikka bog‘langan davomat mavjud; uni qayta ochib bo‘lmaydi':
    'К графику привязана посещаемость; открыть его повторно нельзя',
  'Bu grafikda tasdiqlangan smena o‘zgarishlari bor. Qayta ochish o‘rniga yangi smena o‘zgarishi so‘rovidan foydalaning.':
    'В этом графике есть утверждённые изменения смен. Вместо повторного открытия используйте новую заявку на изменение смены.',
  'Faqat tasdiqlashga yuborilgan grafik rad etiladi':
    'Отклонить можно только график, отправленный на утверждение',
  'Grafik holati allaqachon o‘zgargan. Sahifani yangilang.':
    'Статус графика уже изменился. Обновите страницу.',
  'Faqat tasdiqlangan grafik smenasi o‘zgartiriladi':
    'Изменить можно только смену утверждённого графика',
  'Faqat ish smenasi o‘rnini bosiladi yoki almashtiriladi':
    'Заменить или обменять можно только рабочую смену',
  'Yo‘qlik turi noto‘g‘ri': 'Неверный тип отсутствия',
  'Faqat o‘z smenangiz uchun so‘rov yuboring':
    'Отправляйте заявку только на свою смену',
  'Almashiladigan ikkinchi smenani tanlang': 'Выберите вторую смену для обмена',
  'Almashiladigan smena noto‘g‘ri': 'Неверная смена для обмена',
  'O‘rnini bosadigan xodimni tanlang': 'Выберите сотрудника на замену',
  'Tanlangan smena uchun yakunlanmagan o‘zgarish so‘rovi mavjud':
    'По выбранной смене уже есть незавершённая заявка на изменение',
  'O‘rnini bosadigan xodim noto‘g‘ri': 'Неверный сотрудник на замену',
  'Faqat o‘z smenangizni tanlang': 'Выбирайте только свою смену',
  'Faqat tasdiqlangan ish smenasi uchun so‘rov yuboriladi':
    'Заявку можно отправить только на утверждённую рабочую смену',
  'Smena o‘zgarishi topilmadi': 'Изменение смены не найдено',
  'Bu so‘rovni qabul qilib bo‘lmaydi': 'Эту заявку принять нельзя',
  'Bu smena o‘zgarishini faqat tanlangan xodim qabul qiladi':
    'Это изменение смены может принять только выбранный сотрудник',
  'Bu so‘rovga javob berib bo‘lmaydi': 'На эту заявку ответить нельзя',
  'Bu smena o‘zgarishiga faqat tanlangan xodim javob beradi':
    'На это изменение смены отвечает только выбранный сотрудник',
  'Faqat o‘zingiz yuborgan so‘rovni bekor qiling':
    'Отменять можно только отправленную вами заявку',
  'Bu so‘rovni bekor qilib bo‘lmaydi': 'Эту заявку отменить нельзя',
  'So‘rov holati rahbar tasdig‘i uchun tayyor emas':
    'Статус заявки не готов к утверждению руководителем',
  'Avval tanlangan xodim smena o‘zgarishini qabul qilishi kerak':
    'Сначала выбранный сотрудник должен принять изменение смены',
  'So‘rov allaqachon ko‘rib chiqilgan yoki grafik qayta tahrirlashga ochilgan':
    'Заявка уже рассмотрена или график открыт для повторного редактирования',
  'Ikkinchi smena topilmadi': 'Вторая смена не найдена',
  'O‘rnini bosadigan xodim topilmadi': 'Сотрудник на замену не найден',
  'Bu so‘rovni rad etib bo‘lmaydi': 'Эту заявку отклонить нельзя',
  'So‘rov allaqachon ko‘rib chiqilgan': 'Заявка уже рассмотрена',
  'Grafikda birorta ham katak yo‘q': 'В графике нет ни одной ячейки',
  'Post rejadagi smena o‘zgargan yoki reja qayta tahrirlashga ochilgan':
    'Смена в плане постов изменилась или план открыт для повторного редактирования',
  'Bu smena uchun yakunlanmagan o‘zgarish so‘rovi mavjud':
    'По этой смене уже есть незавершённая заявка на изменение',
  'O‘rnini bosadigan xodimda shu kuni boshqa smena mavjud':
    'У сотрудника на замену в этот день есть другая смена',
  'Xodimlardan birida almashiladigan kunda boshqa ish smenasi mavjud':
    'У одного из сотрудников в день обмена есть другая рабочая смена',
  'Bu muassasada post bo‘yicha grafik rejimi yoqilmagan':
    'В этом учреждении не включён режим графика по постам',
  'Fayl yuklanmadi': 'Файл не загружен',
  'month va year kerak': 'Нужны month и year',
  'Tasdiqlangan post rejasidan kelgan grafikni bu yerdan o‘zgartirib bo‘lmaydi. Post rejasidagi o‘zgarish jarayonidan foydalaning.':
    'График из утверждённого плана постов здесь изменить нельзя. Используйте процесс изменений в плане постов.',
  'Smena topilmadi yoki boshqa muassasaga tegishli':
    'Смена не найдена или относится к другому учреждению',
  "Smena tanlanganda xodimlar bitta muassasadan bo'lishi kerak":
    'При выборе смены сотрудники должны быть из одного учреждения',
  'Bu xodim boshqa muassasaga tegishli':
    'Этот сотрудник относится к другому учреждению',
  "Xodimga kasalxona biriktirilmagan. Avval xodim ma'lumotlarini to'ldiring.":
    'Сотруднику не назначена больница. Сначала заполните данные сотрудника.',
  "Smenlar yaratib bo'lmadi. Sozlamalar > Smenlar bo'limiga o'ting.":
    'Не удалось создать смены. Перейдите в Настройки > Смены.',
  'employeeIds, departmentId yoki hospitalId kerak':
    'Нужны employeeIds, departmentId или hospitalId',
  'employeeId yoki employeeIds kerak': 'Нужен employeeId или employeeIds',
  "Ro'yxatdagi xodimlardan biri boshqa muassasaga tegishli":
    'Один из сотрудников в списке относится к другому учреждению',
  'Grafik yozuvi topilmadi': 'Запись графика не найдена',
  "O'zgartirish uchun maydon yuborilmadi": 'Не переданы поля для изменения',
  'Post rejali muassasada grafik har oy post rejadan yangidan tuziladi — oldingi oydan nusxa olinmaydi':
    'В учреждении с планом постов график каждый месяц составляется заново из плана — копия с прошлого месяца не делается',
  "Fayl bo'sh yoki noto'g'ri formatda": 'Файл пустой или в неверном формате',
  "Sana formati noto'g'ri": 'Неверный формат даты',
  "Bu muassasada almashish «Mening grafigim» (reja) bo'limi orqali qilinadi":
    'В этом учреждении обмен выполняется через раздел «Мой график» (план)',
  "O'tgan kunni almashtirib bo'lmaydi": 'Прошедший день обменять нельзя',
  'Smena boshlanishiga 1 soatdan kam qoldi — rahbar bilan bevosita gaplashing':
    'До начала смены осталось меньше часа — поговорите с руководителем напрямую',
  'Bu kuni sizda ish smenasi yo‘q': 'В этот день у вас нет рабочей смены',
  "Hamkasb topilmadi (faqat o'z bo'limingizdagi xodim)":
    'Коллега не найден (только сотрудник вашего отдела)',
  "Bu kun uchun almashish so'rovi allaqachon bor":
    'Заявка на обмен на этот день уже есть',
  'Hamkasb bu kuni o‘zi ishlaydi': 'Коллега сам работает в этот день',
  'Hamkasb bu kuni ta’tilda yoki band':
    'Коллега в этот день в отпуске или занят',
  'Almashish kuni tanlanmagan': 'День обмена не выбран',
  'Hamkasbning bu kuni smenasi yo‘q': 'У коллеги нет смены в этот день',
  'Ikkalangiz bir xil smenadasiz — almashishga hojat yo‘q':
    'Вы оба в одной смене — обмен не нужен',
  'Siz hamkasbning kunida o‘zingiz ishlaysiz':
    'В день коллеги вы сами работаете',
  'Hamkasbning kunida siz ta’tildasiz yoki bandsiz':
    'В день коллеги вы в отпуске или заняты',
  'Hamkasb sizning kuningizda o‘zi ishlaydi': 'Коллега сам работает в ваш день',
  'Hamkasb sizning kuningizda ta’tilda yoki band':
    'Коллега в ваш день в отпуске или занят',
  "So'rov topilmadi yoki allaqachon javob berilgan":
    'Заявка не найдена или на неё уже ответили',
  "Bu so'rovni bekor qilib bo'lmaydi": 'Эту заявку отменить нельзя',
  "So'rov topilmadi": 'Заявка не найдена',
  'Hamkasb hali rozilik bermagan': 'Коллега ещё не дал согласие',
  "So'rov allaqachon ko'rib chiqilgan": 'Заявка уже рассмотрена',
  "So'rovdan keyin grafik o'zgargan — xodimlar yangi so'rov yuborishi kerak":
    'После заявки график изменился — сотрудникам нужно отправить новую заявку',
  "startTime HH:MM formatida bo'lishi kerak":
    'startTime должен быть в формате HH:MM',
  "endTime HH:MM formatida bo'lishi kerak":
    'endTime должен быть в формате HH:MM',
  "lunchStart HH:MM formatida bo'lishi kerak":
    'lunchStart должен быть в формате HH:MM',
  "lunchEnd HH:MM formatida bo'lishi kerak":
    'lunchEnd должен быть в формате HH:MM',
  "Kasalxona tanlanmagan. Yuqoridagi ro'yxatdan kasalxonani tanlang.":
    'Больница не выбрана. Выберите больницу в списке выше.',
  'Smen topilmadi': 'Смена не найдена',
  'Bu nomli smen mavjud': 'Смена с таким названием уже существует',
  "Smen yaratib bo'lmadi — nom band":
    'Не удалось создать смену — название занято',
  "Ishdan bo'shagan xodimga ruxsat berilmaydi":
    'Уволенному сотруднику доступ не предоставляется',
  "Xodimning telefon raqami kiritilmagan yoki noto'g'ri. Avval xodim kartasida raqamni to'g'rilang.":
    'Номер телефона сотрудника не указан или неверен. Сначала исправьте номер в карточке сотрудника.',
  'Ulanish topilmadi': 'Подключение не найдено',
  "Telegram bot hozircha sozlanmagan. Keyinroq urinib ko'ring.":
    'Telegram-бот пока не настроен. Попробуйте позже.',
  'hospitalId kerak': 'Нужен hospitalId',
  'Muassasa aniqlanmadi': 'Учреждение не определено',
  "Platforma darajasidagi foydalanuvchi holatini shu yerdan o'zgartirib bo'lmaydi":
    'Статус пользователя уровня платформы здесь изменить нельзя',
  'Platforma darajasidagi rollar (SUPER_ADMIN/MINISTRY) shu yerdan tayinlanmaydi':
    'Роли уровня платформы (SUPER_ADMIN/MINISTRY) здесь не назначаются',
  'Bu rol uchun foydalanuvchi avval muassasaga biriktirilishi kerak':
    'Для этой роли пользователя сначала нужно привязать к учреждению',
  'Platforma darajasidagi foydalanuvchi uchun ruxsatlar shu yerdan boshqarilmaydi':
    'Права пользователя уровня платформы здесь не управляются',
  "Noto'g'ri joy identifikatori": 'Неверный идентификатор места',
  'Joy koordinatasini aniqlash sozlanmagan. Nuqtani xaritadan tanlang.':
    'Определение координат места не настроено. Выберите точку на карте.',
  'Qidiruv natijasi eskirgan. Qidiruvni qaytadan bajaring.':
    'Результат поиска устарел. Выполните поиск заново.',
  "Bugungi manzil aniqlash limiti tugadi. Nuqtani xaritadan tanlang yoki xarita havolasini qo'ying.":
    'Дневной лимит определения адресов исчерпан. Выберите точку на карте или вставьте ссылку на карту.',
  "Joy koordinatasini olib bo'lmadi. Birozdan so'ng urinib ko'ring yoki nuqtani xaritadan tanlang.":
    'Не удалось получить координаты места. Попробуйте чуть позже или выберите точку на карте.',
  'Bu joyning koordinatasi topilmadi. Nuqtani xaritadan tanlang.':
    'Координаты этого места не найдены. Выберите точку на карте.',
  "Juda ko'p qidiruv. Bir daqiqadan so'ng qayta urinib ko'ring.":
    'Слишком много запросов поиска. Повторите через минуту.',
  'Kenglik va uzunlik birga yuborilishi kerak':
    'Широту и долготу нужно отправлять вместе',
  "Ro'yxatda bu muassasaga tegishli bo'lmagan yoki ishdan bo'shagan xodim bor":
    'В списке есть сотрудник, не относящийся к этому учреждению или уволенный',
  "Xodim topilmadi yoki ishdan bo'shagan": 'Сотрудник не найден или уволен',
  "Ro'yxatda bu muassasaga tegishli bo'lmagan ish joyi bor":
    'В списке есть рабочее место, не относящееся к этому учреждению',
  'Tasdiqlanmagan shaxsiy markaz topilmadi':
    'Неподтверждённый личный центр не найден',
  'Ish joyi topilmadi': 'Рабочее место не найдено',
};

/** `{0}` — o'zgaruvchan qism (ism, son, sana...) */
export const ERROR_TEMPLATES_RU: [string, string][] = [
  [
    "Muassasa bloklangan, tizimga kirish yopilgan. Telegram: @{0} yoki tel: {1} orqali bog'laning.",
    'Учреждение заблокировано, вход в систему закрыт. Свяжитесь через Telegram: @{0} или по телефону: {1}.',
  ],
  [
    "Joylashuv aniqligi past (±{0} m). Ochiqroq joyga chiqib, bir necha soniya kuting va qayta urinib ko'ring.",
    'Низкая точность местоположения (±{0} м). Выйдите на более открытое место, подождите несколько секунд и повторите попытку.',
  ],
  [
    "Siz {0} {1} uzoqdasiz (ruxsat: {2}m). Ish joyida bo'lgan holda check-in qiling.",
    'Вы находитесь в {0} {1} (допустимо: {2} м). Отмечайте приход, находясь на рабочем месте.',
  ],
  [
    'Kelishingiz allaqachon qayd etilgan ({0}). Holat yangilandi — endi ketishni belgilashingiz mumkin.',
    'Ваш приход уже отмечен ({0}). Статус обновлён — теперь можно отметить уход.',
  ],
  [
    'Check-out hali erta. {0} daqiqa kutish kerak (minimum 2 soat ish vaqti).',
    'Отмечать уход ещё рано. Нужно подождать {0} мин (минимум 2 часа работы).',
  ],
  [
    "Rol faqat quyidagilardan biri bo'lishi mumkin: {0}",
    'Роль может быть только одной из: {0}',
  ],
  [
    "Sizda {0} huquqi yo'q — bu foydalanuvchi darajasi sizdan past emas",
    'У вас нет права {0} — уровень этого пользователя не ниже вашего',
  ],
  [
    'Jarima ko‘rsatilgan hisoblash bazasining {0}% limitidan oshdi',
    'Штраф превысил лимит {0}% от указанной базы расчёта',
  ],
  [
    'Bu JSHSHIR muassasada boshqa xodimga biriktirilgan: {0}',
    'Этот ПИНФЛ в учреждении привязан к другому сотруднику: {0}',
  ],
  [
    "Xodimning {0} ta tasdiqlangan oylik hisobi bor — uni o'chirib bo'lmaydi. \"Ishdan bo'shatish\" orqali arxivga o'tkazing.",
    'У сотрудника есть утверждённые расчёты зарплаты ({0} шт.) — удалить нельзя. Переведите в архив через «Уволить».',
  ],
  ['HikConnect token xatosi: {0} — {1}', 'Ошибка токена HikConnect: {0} — {1}'],
  [
    'HikConnect token olishda xato: {0}',
    'Ошибка получения токена HikConnect: {0}',
  ],
  ['HikConnect API xatosi: {0} — {1}', 'Ошибка API HikConnect: {0} — {1}'],
  [
    'HikConnect bilan ulanishda xato: {0}',
    'Ошибка подключения к HikConnect: {0}',
  ],
  [
    "Bu muddat uchun allaqachon {0} so'rov mavjud",
    'На этот период уже есть заявка ({0})',
  ],
  ["So'rov allaqachon {0} holatida", 'Заявка уже в статусе {0}'],
  [
    'Bo‘sh smena ko‘pi bilan {0} kun oldinga e’lon qilinadi',
    'Свободную смену можно объявить не более чем на {0} дн. вперёд',
  ],
  [
    'Bu xodimlar smenani ola olmaydi: {0}',
    'Эти сотрудники не могут взять смену: {0}',
  ],
  [
    '{0} endi bu smenani ola olmaydi: {1}',
    '{0} больше не может взять эту смену: {1}',
  ],
  ['Bu smenani ola olmaysiz: {0}', 'Вы не можете взять эту смену: {0}'],
  [
    'Xodimning smenalari kesishmoqda: {0}',
    'Смены сотрудника пересекаются: {0}',
  ],
  [
    'Smena o‘zgarishi ko‘pi bilan {0} kun oldinga rejalashtiriladi',
    'Изменение смены можно запланировать не более чем на {0} дн. вперёд',
  ],
  [
    'Smena o‘zgarishi so‘rovi bog‘langan katakni o‘chirib bo‘lmaydi: {0}. Katakni o‘chirmasdan, smenasini o‘zgartiring.',
    'Нельзя удалить ячейку, связанную с заявкой на изменение смены: {0}. Не удаляя ячейку, измените её смену.',
  ],
  ["Noto'g'ri holat: {0}", 'Неверный статус: {0}'],
  [
    "Smena almashish ko'pi bilan {0} kun oldinga rejalashtiriladi",
    'Обмен сменами можно запланировать не более чем на {0} дн. вперёд',
  ],
  [
    "Bitta muassasada ko'pi bilan {0} kishiga ruxsat beriladi. Avval kimningdir ruxsatini olib tashlang.",
    'В одном учреждении доступ можно дать не более чем {0} людям. Сначала снимите доступ у кого-нибудь.',
  ],
];
