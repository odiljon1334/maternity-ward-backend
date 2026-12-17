/**
 * Push va ilova ichidagi bildirishnomalar matni (sarlavha/matn) — ruscha.
 * Kalit — kodda yozilgan o'zbekcha matn; kirillcha avtomatik yasaladi.
 * Shablon qiymatlari ({0}) ham shu katalogdan qayta o'tadi (oy, sabab, tur...).
 */
export const NOTIFY_RU: Record<string, string> = {
  "Yangi ta'til so'rovi 📋": 'Новая заявка на отпуск 📋',
  "Ta'til tasdiqlandi ✅": 'Отпуск утверждён ✅',
  "Ta'til rad etildi ❌": 'Отпуск отклонён ❌',
  "Ta'til bekor qilindi ⚠️": 'Отпуск отменён ⚠️',
  "Ta'til": 'Отпуск',
  Kasal: 'Больничный',
  Shaxsiy: 'Личное',
  "Tuğruq ta'tili": 'Декретный отпуск',
  "Tug'ruq ta'tili": 'Декретный отпуск',
  "Haqsiz ta'til": 'Отпуск без содержания',
  'Maosh hisoblandi 💰': 'Зарплата рассчитана 💰',
  "Grafigingiz o'zgardi 📅": 'Ваш график изменён 📅',
  'Maosh tasdiqlandi 💰': 'Зарплата утверждена 💰',
  'Bugungi ish kuni boshlandi 🏥': 'Рабочий день начался 🏥',
  'Iltimos, check-in qilishni unutmang':
    'Пожалуйста, не забудьте отметить приход',
  'Xodim ish joyini tark etdi ⚠️': 'Сотрудник покинул рабочее место ⚠️',
  'Soxta joylashuv aniqlandi 🚩': 'Обнаружено поддельное местоположение 🚩',
  'kelishni belgilashda': 'при отметке прихода',
  'ketishni belgilashda': 'при отметке ухода',
  'ish vaqtida': 'в рабочее время',
  'Check-out eslatmasi ⏰': 'Напоминание об уходе ⏰',
  'Ish vaqtingiz tugadi. Iltimos, check-out qilishni unutmang!':
    'Ваше рабочее время закончилось. Пожалуйста, не забудьте отметить уход!',
  'Check-out qilinmadi ⚠️': 'Уход не отмечен ⚠️',
  'Terminal aloqasi tiklandi ✅': 'Связь с терминалом восстановлена ✅',
  'Terminal bilan aloqa uzildi ⚠️': 'Связь с терминалом потеряна ⚠️',
  "Smena almashish so'rovi 🔁": 'Заявка на обмен сменами 🔁',
  'Almashish tasdiqlandi ✅': 'Обмен подтверждён ✅',
  'Almashish rad etildi': 'Обмен отклонён',
  "Hamkasb rozi bo'ldi ✅": 'Коллега согласился(ась) ✅',
  'Kechikish haqida xabar 🕒': 'Сообщение об опоздании 🕒',
  'Kechikish uzrli deb topildi ✅': 'Опоздание признано уважительным ✅',
  'Kechikish xabari rad etildi': 'Сообщение об опоздании отклонено',
  'Rahbariyat xabaringizni tasdiqladi — bugungi kechikish uzrli hisoblanadi.':
    'Руководство подтвердило ваше сообщение — сегодняшнее опоздание считается уважительным.',
  'Rahbariyat xabaringizni rad etdi.': 'Руководство отклонило ваше сообщение.',
  "Yo'l tirband": 'Пробки на дороге',
  'Transport (taksi, avtobus)': 'Транспорт (такси, автобус)',
  'Oilaviy sabab': 'Семейные обстоятельства',
  "Sog'liq": 'Здоровье',
  'Boshqa sabab': 'Другая причина',
  "Smena o'zgarishi so'rovi": 'Заявка на изменение смены',
  "Smena so'rovi qabul qilindi": 'Заявка на смену принята',
  "Tanlangan xodim so'rovni qabul qildi. Rahbar tasdig'i kutilmoqda.":
    'Выбранный сотрудник принял заявку. Ожидается подтверждение руководителя.',
  "Smena so'rovi rad etildi": 'Заявка на смену отклонена',
  "Tanlangan xodim smena o'zgarishiga rozi bo'lmadi.":
    'Выбранный сотрудник не согласился на изменение смены.',
  "Smena so'rovi bekor qilindi": 'Заявка на смену отменена',
  "So'rov yuborgan xodim smena o'zgarishini bekor qildi.":
    'Сотрудник, отправивший заявку, отменил изменение смены.',
  "Smena o'zgarishi tasdiqlandi": 'Изменение смены утверждено',
  "Rahbar smena o'zgarishini tasdiqladi. Amaldagi grafik yangilandi.":
    'Руководитель утвердил изменение смены. Действующий график обновлён.',
  "Smena o'zgarishi rad etildi": 'Изменение смены отклонено',
  'Yuz tekshiruvi: tasdiqlanmagan check-inlar':
    'Проверка лица: неподтверждённые отметки прихода',
  'Yuz tekshiruvi: shubhali check-in':
    'Проверка лица: подозрительная отметка прихода',
  'selfida yuz aniqlanmadi': 'на селфи лицо не обнаружено',
  'selfi profil rasmiga mos kelmadi': 'селфи не совпало с фото профиля',
  'Telegram xabar yuborildi': 'Сообщение в Telegram отправлено',
  Yanvar: 'Январь',
  Fevral: 'Февраль',
  Mart: 'Март',
  Aprel: 'Апрель',
  May: 'Май',
  Iyun: 'Июнь',
  Iyul: 'Июль',
  Avgust: 'Август',
  Sentabr: 'Сентябрь',
  Sentyabr: 'Сентябрь',
  Oktabr: 'Октябрь',
  Oktyabr: 'Октябрь',
  Noyabr: 'Ноябрь',
  Dekabr: 'Декабрь',
  yanvar: 'январь',
  fevral: 'февраль',
  mart: 'март',
  aprel: 'апрель',
  may: 'май',
  iyun: 'июнь',
  iyul: 'июль',
  avgust: 'август',
  sentabr: 'сентябрь',
  sentyabr: 'сентябрь',
  oktabr: 'октябрь',
  oktyabr: 'октябрь',
  noyabr: 'ноябрь',
  dekabr: 'декабрь',
};

/** Aniqroq shablon oldinda turadi (birinchi moslik olinadi) */
export const NOTIFY_TEMPLATES_RU: [string, string][] = [
  ["{0} — {1} so'rov yubordi", '{0} — отправил(а) заявку: {1}'],
  ["{0} so'rovingiz tasdiqlandi", 'Ваша заявка ({0}) одобрена'],
  ["{0} so'rovingiz rad etildi", 'Ваша заявка ({0}) отклонена'],
  [
    "{0} so'rovingiz bekor qilindi. Grafigingizni tekshiring",
    'Ваша заявка ({0}) отменена. Проверьте свой график',
  ],
  ['{0} — ish kuni, {1}', '{0} — рабочий день, {1}'],
  ['{0} — dam olish kuni', '{0} — выходной'],
  [
    "Grafigingizda {0} kun o'zgardi. Tekshirib ko'ring",
    'Дней с изменениями в вашем графике: {0}. Проверьте его',
  ],
  ["{0} {1} — {2} so'm", '{0} {1} — {2} сум'],
  [
    '{0} ish joyidan {1}m uzoqlashdi',
    '{0} отошёл(ла) от рабочего места на {1} м',
  ],
  [
    '{0} {1} soxta GPS ilovasidan foydalandi',
    '{0} {1} использовал(а) приложение поддельного GPS',
  ],
  [
    "{0} bugun check-out qilmadi. Davomat grafik bo'yicha {1} da avtomatik yakunlandi.",
    '{0} сегодня не отметил(а) уход. Посещаемость автоматически закрыта по графику в {1}.',
  ],
  ['{0} yana online holatga qaytdi', '{0} снова онлайн'],
  ['{0} bir necha daqiqadan beri offline', '{0} офлайн уже несколько минут'],
  [
    '{0} — taxminan {1} daqiqa kechikadi ({2})',
    '{0} — опоздает примерно на {1} мин ({2})',
  ],
  [
    'Rahbariyat xabaringizni rad etdi. Izoh: {0}',
    'Руководство отклонило ваше сообщение. Комментарий: {0}',
  ],
  ["Rahbar so'rovni rad etdi: {0}", 'Руководитель отклонил заявку: {0}'],
  [
    "{0} ta check-in {1} kun ichida yuz bo'yicha tasdiqlanmadi: {2}. Sabab — profil rasmi yo'q yoki yaroqsiz: xodimlar profiliga rasm yuklang.",
    '{0} отметок прихода не подтверждены по лицу в течение {1} дн.: {2}. Причина — нет фото профиля или оно непригодно: загрузите фото в профили сотрудников.',
  ],
  [
    "{0} ta check-in {1} kun ichida yuz bo'yicha tasdiqlanmadi: {2}. Davomat yozuvlarini tekshiring.",
    '{0} отметок прихода не подтверждены по лицу в течение {1} дн.: {2}. Проверьте записи посещаемости.',
  ],
  ['{0} va yana {1} kishi', '{0} и ещё {1} чел.'],
  [
    '{0} — {1} {2} check-in: {3}. Davomat yozuvini tekshiring.',
    '{0} — отметка прихода {1} {2}: {3}. Проверьте запись посещаемости.',
  ],
  ['{0} oyi grafigi kiritilmagan', 'График на {0} не внесён'],
  [
    "{0} ta xodimning {1} grafigi yo'q.",
    'У {0} сотрудников нет графика на {1}.',
  ],
  ["Bo'limlar: {0}.", 'Отделы: {0}.'],
  ["{0} va yana {1} ta bo'lim", '{0} и ещё {1} отд.'],
  [
    '{0} ta post uchun {1} rejasi tasdiqlanmagan: {2}.',
    'План на {1} не утверждён для {0} постов: {2}.',
  ],
  ['{0} va yana {1} ta', '{0} и ещё {1}'],
  [
    "Yangi oyga {0} kun qoldi. Grafik kiritilmasa, 1-{1}dan xodimlar «Grafik yo'q» holatida bo'ladi: kelmaganlik va kechikish aniqlanmaydi, maosh standart 5 kunlik me'yor bo'yicha hisoblanadi.",
    'До нового месяца осталось {0} дн. Если график не будет внесён, с начала месяца ({1}) сотрудники окажутся в статусе «Нет графика»: неявки и опоздания не определяются, зарплата рассчитывается по стандартной 5-дневной норме.',
  ],
];
