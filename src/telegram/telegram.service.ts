import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { Telegraf, Markup, type Context } from 'telegraf';
import type { NewInvoiceParameters } from 'telegraf/typings/telegram-types';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import { formatMinutes } from '../common/utils/payment.util';
import { NOT_BLOCKED_HOSPITAL_SUBSCRIPTION } from '../common/utils/hospital-access.util';
import { getStaffPricing } from '../common/utils/pricing.util';
import { toCustom } from '../payments/payments.service';
import { SubscriptionBillingService } from '../payments/subscription-billing.service';
import { addPeriods } from '../payments/billing.util';
import { DateUtil } from '../common/utils/date.util';
import { unexcusedLate } from '../attendance-notices/notice-excuse.util';
import {
  BotLinkCandidate,
  LINK_PAYLOAD_PREFIX,
  TelegramAccessService,
} from './telegram-access.service';
import {
  checkedInText,
  checkedOutText,
  checkinReminderText,
  checkoutDueText,
  esc,
  linkedText,
} from './employee-messages';
import {
  bt,
  intlOf,
  hasBotKey,
  renderMsg,
  type BotMsg,
  guessBotLocale,
  isBotLocale,
  matchesBotKey,
  withBotLocale,
  DEFAULT_BOT_LOCALE,
  type BotKey,
  type BotLocale,
} from './i18n';

const TZ = process.env.TIMEZONE || 'Asia/Tashkent';

export type DecisionKind = 'notice' | 'swap' | 'openshift';
/** Xodimning shaxsiy chatidagi tugma (masalan bo'sh smena: Olaman / Yo'q) */
export type EmployeeActionKind = 'openshift';
export type EmployeeActionHandler = (
  id: string,
  verb: 'take' | 'skip',
  chatId: string,
) => Promise<string>;
export type DecisionHandler = (
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  sub: { hospitalId: string | null; employeeId: string | null },
) => Promise<string>;

// ─── Yandex Static Maps ───────────────────────────────────────────────────────
// API key .env da YANDEX_MAPS_KEY=... sifatida saqlang
// Key bo'lmasa ham asosiy map ishlaydi (limitlangan)
const YANDEX_KEY = process.env.YANDEX_MAPS_KEY || '';

/**
 * Yandex Static Maps URL — map rasmini olish uchun
 * @param lat, lng — koordinatalar
 * @param markerColor — 'rd' (red), 'gn' (green), 'bl' (blue)
 */
function yandexStaticMapUrl(
  lat: number,
  lng: number,
  markerColor = 'rd',
): string {
  const key = YANDEX_KEY ? `&apikey=${YANDEX_KEY}` : '';
  return (
    `https://static-maps.yandex.ru/1.x/?lang=uz_UZ` +
    `&ll=${lng},${lat}&z=16&l=map&size=450,300` +
    `&pt=${lng},${lat},pm2${markerColor}m${key}`
  );
}

/** Yandex Maps havolasi (interaktiv) */
function yandexMapLink(lat: number, lng: number): string {
  return `https://yandex.uz/maps/?pt=${lng},${lat}&z=16&l=map`;
}

/**
 * Haversine formulasi — ikkita GPS nuqta orasidagi masofani hisoblab beradi (metr)
 */
function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6_371_000; // Yer radiusi metrda
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Yandex Static Maps URL dan rasm buffer ni yuklab olish */
function fetchImageBuffer(url: string): Promise<Buffer | null> {
  return new Promise((resolve) => {
    https
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          resolve(null);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', () => resolve(null));
      })
      .on('error', () => resolve(null));
  });
}

// Max list length before truncating (Telegram 4096 char limit)
const MAX_LIST = 50;

function nowStr() {
  return new Date().toLocaleTimeString('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TZ,
  });
}

function todayDateStr() {
  return new Date().toLocaleDateString('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: TZ,
  });
}

/** Keyboard: ulashilmagan → faqat "Tizimga ulanish", ulashilgan → barcha tugmalar */
/** "2026-09" → joriy tilda "Sentabr 2026" / "Сентябрь 2026" (oy nomlari cr.24…cr.35) */
function periodText(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${bt(`cr.${23 + m}` as BotKey)} ${y}`;
}

/** Qoplama oralig'i: "Sentabr 2026" yoki "Sentabr 2026 – Avgust 2027" */
function coverageText(start: string, months: number): string {
  return months <= 1
    ? periodText(start)
    : `${periodText(start)} – ${periodText(addPeriods(start, months - 1))}`;
}

/** Tarif nomi joriy tilda (noma'lum bo'lsa — o'zi) */
function planText(label: string): string {
  const k = `plan.${label}`;
  return hasBotKey(k) ? bt(k) : label;
}

/** Oddiy xodim (shaxsiy ulanish) menyusi */
function employeeKeyboard(remindersOn: boolean) {
  return Markup.inlineKeyboard([
    [Markup.button.callback(bt('b.8'), 'cmd_my_today')],
    [
      Markup.button.callback(
        remindersOn ? bt('b.9') : bt('b.10'),
        'cmd_my_reminders',
      ),
    ],
    [Markup.button.callback(bt('b.11'), 'cmd_my_unlink')],
  ]);
}

/**
 * Pastki doimiy menyu — har bir buyruq tugma orqali (buyruq yozish shart emas).
 * `persistent`: Android klaviaturani yashirib qo'ymaydi (avval `oneTime` bilan
 * raqam tugmasi bir marta ko'rinib, keyin faqat ⌨️ belgisi orqali chiqardi).
 */
function managerMenu() {
  return Markup.keyboard([
    [bt('k.today'), bt('k.absent')],
    [bt('k.week'), bt('k.month')],
    [bt('k.subscription'), bt('k.settings')],
    [bt('k.lang'), bt('k.help'), bt('k.hide')],
  ])
    .resize()
    .persistent();
}

function employeeMenu() {
  return Markup.keyboard([
    [bt('k.myToday')],
    [bt('k.mySettings'), bt('k.lang')],
    [bt('k.help'), bt('k.hide')],
  ])
    .resize()
    .persistent();
}

/** Ulanmagan foydalanuvchi: raqam tugmasi doim ko'rinib turadi */
function guestMenu() {
  return Markup.keyboard([
    [Markup.button.contactRequest(bt('k.share'))],
    [bt('k.lang'), bt('k.help')],
  ])
    .resize()
    .persistent()
    .placeholder(bt('k.sharePh'));
}

/** Ulanish oqimidagi chaqiruvlar uchun */
const contactKeyboard = guestMenu;

/** Til tanlash — har bir tugma o'z tilida yoziladi */
function langKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🇺🇿 O‘zbekcha (lotin)', 'lang:uz')],
    [Markup.button.callback('🇺🇿 Ўзбекча (кирилл)', 'lang:uz-Cyrl')],
    [Markup.button.callback('🇷🇺 Русский', 'lang:ru')],
  ]);
}
const LANG_PROMPT = '🌐 Tilni tanlang · Тилни танланг · Выберите язык';

const linkInstructions = () => bt('k.linkHelp');

/** Sub-keyboard for today detail.
 *  XAVFSIZLIK: callback data'da hospitalId YO'Q — handler shifoxonani doim
 *  chat obunasidan oladi (callback data'ni mijoz soxtalashtirishi mumkin). */
function todayDetailKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(bt('b.13'), 'cmd_came'),
      Markup.button.callback(bt('b.14'), 'cmd_notcame'),
    ],
  ]);
}

/** Chatga yangi xabar chiqaradigan Telegram API metodlari */
const OUTGOING_TELEGRAM_METHODS: ReadonlySet<string> = new Set([
  'sendMessage',
  'sendPhoto',
  'sendDocument',
  'sendVideo',
  'sendAudio',
  'sendVoice',
  'sendAnimation',
  'sendMediaGroup',
  'sendLocation',
  'sendContact',
  'sendInvoice',
  'copyMessage',
  'copyMessages',
  'forwardMessage',
  'forwardMessages',
]);

export class HospitalBlockedTelegramError extends Error {
  readonly code = 'HOSPITAL_BLOCKED';
  constructor() {
    super('Muassasa bloklangan — Telegram xabari yuborilmadi');
  }
}

@Injectable()
export class TelegramService implements OnModuleInit {
  private readonly logger = new Logger(TelegramService.name);
  private bot: Telegraf;
  /** Blok filtrisiz asl callApi (faqat hisob-varaq kabi billing xabarlari uchun) */
  private rawCallApi?: (
    method: string,
    payload: any,
    options?: any,
  ) => Promise<any>;
  private botUsername: string | null = null;
  /** Rahbar tugmalari (tasdiqlash/rad etish) — so'rov turi bo'yicha servislar ro'yxatdan o'tkazadi */
  private decisionHandlers = new Map<DecisionKind, DecisionHandler>();
  private employeeActionHandlers = new Map<
    EmployeeActionKind,
    EmployeeActionHandler
  >();
  /** Xodim shaxsiy Telegramini ulaganda chaqiriladi (kutib turgan xabarlar) */
  private personalLinkListeners: Array<
    (employeeIds: string[]) => Promise<unknown>
  > = [];

  // Bir raqam bir nechta muassasadagi ruxsatli xodimga mos kelsa — tanlov
  // kutilmoqda. Callback'da faqat INDEX yuboriladi, ID emas.
  private pendingChoices = new Map<
    string,
    { candidates: BotLinkCandidate[]; expiresAt: number }
  >();

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly access: TelegramAccessService,
    private readonly billing: SubscriptionBillingService,
  ) {}

  async onModuleInit() {
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    if (!token || token === 'your_telegram_bot_token') {
      this.logger.warn('TELEGRAM_BOT_TOKEN not set — bot disabled');
      return;
    }

    this.bot = new Telegraf(token);
    this.silenceBlockedHospitalChats();
    // To'lov tokeni formati: <provayder_id>:TEST|LIVE:<...> (BotFather → Payments)
    const payToken = this.config.get<string>('TELEGRAM_PAYMENT_TOKEN');
    if (payToken) {
      const m = /^\d+:(TEST|LIVE):\S+$/.exec(payToken.trim());
      if (!m) {
        this.logger.warn(
          "TELEGRAM_PAYMENT_TOKEN formati noto'g'ri (kutilgan: 123456:LIVE:xxxx) — bot to'lovlari ishlamaydi",
        );
      } else if (m[1] === 'TEST') {
        this.logger.warn(
          'TELEGRAM_PAYMENT_TOKEN — TEST rejimi: haqiqiy pul yechilmaydi',
        );
      }
    }
    this.setupCommands();
    // Mobil ilova ulanish havolasi (t.me/<username>?start=...) uchun
    this.botUsername =
      (await this.bot.telegram.getMe().catch(() => null))?.username ??
      this.config.get<string>('TELEGRAM_BOT_USERNAME') ??
      null;
    // "Меню" ro'yxati: standart — o'zbekcha, ruscha Telegram uchun — ruscha
    for (const [locale, language_code] of [
      ['uz', undefined],
      ['ru', 'ru'],
    ] as const) {
      const commands = withBotLocale(locale, () => [
        { command: 'start', description: bt('c.start') },
        { command: 'bugun', description: bt('c.today') },
        { command: 'kelmaganlar', description: bt('c.absent') },
        { command: 'haftalik', description: bt('c.week') },
        { command: 'oylik', description: bt('c.month') },
        { command: 'til', description: bt('c.lang') },
        { command: 'yordam', description: bt('c.help') },
        { command: 'stop', description: bt('c.stop') },
      ]);
      await this.bot.telegram
        .setMyCommands(commands, language_code ? { language_code } : undefined)
        .catch(() => {});
    }

    await this.registerWebhook(
      'TELEGRAM_WEBHOOK_URL',
      'TELEGRAM_WEBHOOK_SECRET',
    );

    this.logger.log('Telegram bot started (webhook mode)');
  }

  /**
   * Bloklangan muassasaga Telegram xabari ketmaydi.
   *
   * Barcha chiquvchi xabarlar (bildirishnoma, hisobot, eslatma, bot
   * javoblari) `telegram.callApi` orqali o'tadi — shu yerda bitta nuqtada
   * tekshiriladi, shuning uchun yangi qo'shilgan xabar turi ham blokni
   * chetlab o'tmaydi. Chat faqat bloklangan muassasa(lar)ga bog'langan
   * bo'lsa jim qoladi; hech qayerga bog'lanmagan chat (ulanish jarayoni)
   * va ochiq muassasa chati odatdagidek ishlaydi.
   */
  private silenceBlockedHospitalChats() {
    const telegram = this.bot.telegram;
    const callApi = telegram.callApi.bind(telegram) as (
      method: string,
      payload: any,
      options?: any,
    ) => Promise<any>;
    this.rawCallApi = callApi;
    (telegram as any).callApi = async (
      method: string,
      payload: any,
      options?: any,
    ) => {
      const chatId = payload?.chat_id;
      if (
        chatId !== undefined &&
        chatId !== null &&
        OUTGOING_TELEGRAM_METHODS.has(method) &&
        (await this.isChatOnlyInBlockedHospitals(String(chatId)))
      ) {
        this.logger.debug?.(
          `Muassasa bloklangan — Telegram xabari yuborilmadi (${method}, chat=${chatId})`,
        );
        // 403 emas: aks holda obuna/eslatmalar "bot bloklangan" deb
        // o'chirib yuborilardi va blok ochilganda xabarlar tiklanmasdi.
        throw new HospitalBlockedTelegramError();
      }
      return callApi(method, payload, options);
    };
  }

  /** Chat bog'langan barcha muassasalar bloklanganmi (bog'lanmagan bo'lsa — yo'q). */
  private async isChatOnlyInBlockedHospitals(chatId: string): Promise<boolean> {
    const [subscriptions, employees] = await Promise.all([
      this.prisma.telegramSubscription.findMany({
        where: {
          ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
          chatId,
          isActive: true,
          hospitalId: { not: null },
        },
        select: { hospital: { select: { isBlocked: true } } },
      }),
      this.prisma.employee.findMany({
        where: { telegramChatId: chatId },
        select: { hospital: { select: { isBlocked: true } } },
      }),
    ]);
    const links = [...subscriptions, ...employees];
    return links.length > 0 && links.every((link) => link.hospital?.isBlocked);
  }

  /**
   * URL va secret ikkalasi ENV'da bo'lsa, webhookni Telegram API orqali
   * atomik yangilaydi. Birortasi yo'q bo'lsa, avvalgi production webhook
   * sozlamasiga mutlaqo tegmaymiz — deploy vaqtida bildirishnomalar uzilmaydi.
   */
  private async registerWebhook(urlKey: string, secretKey: string) {
    const url = this.config.get<string>(urlKey)?.trim();
    const secret = this.config.get<string>(secretKey)?.trim();
    if (!url || !secret) {
      this.logger.warn(
        `${urlKey}/${secretKey} sozlanmagan — mavjud Telegram webhook o'zgartirilmadi`,
      );
      return;
    }

    try {
      await this.bot.telegram.setWebhook(url, { secret_token: secret });
      this.logger.log(
        `Telegram webhook himoyalangan holda ro'yxatdan o'tdi: ${url}`,
      );
    } catch (error) {
      // Eski webhook Telegram tomonida saqlanib qoladi; bitta API xatosi
      // botni yoki Nest startup'ini to'xtatmasligi kerak.
      this.logger.error(
        `Telegram webhook ro'yxatdan o'tmadi: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private setupCommands() {
    const bot = this.bot;

    // ── Til: har bir yangilanish chatning tanlagan tilida ishlaydi ────────────
    bot.use(async (ctx, next) => {
      const id = ctx.chat?.id ?? ctx.from?.id;
      const saved = id != null ? await this.savedLocale(String(id)) : null;
      return withBotLocale(
        saved ?? guessBotLocale(ctx.from?.language_code),
        () => next(),
      );
    });

    /** Inline tugma bo'lsa javob beradi; pastki menyudan (matn) chaqirilsa — jim */
    const ack = (ctx: any) =>
      ctx.callbackQuery ? ctx.answerCbQuery().catch(() => {}) : undefined;

    // ── /start ────────────────────────────────────────────────────────────────
    bot.start(async (ctx) => {
      const chatId = String(ctx.chat.id);
      const username = ctx.from?.username || ctx.from?.first_name || '';

      // Mobil ilovadan kelgan bir martalik havola: /start L_<token>
      const payload = String((ctx as any).payload ?? '').trim();
      if (payload.startsWith(LINK_PAYLOAD_PREFIX)) {
        if (ctx.chat.type !== 'private') return;
        await this.handleAppLink(
          ctx,
          payload.slice(LINK_PAYLOAD_PREFIX.length),
        );
        return;
      }

      if (ctx.chat.type === 'private' && !(await this.savedLocale(chatId))) {
        await ctx.reply(LANG_PROMPT, langKeyboard());
        return;
      }

      // Faqat FAOL subscription username ni yangilaymiz.
      // isActive=false bo'lgan (o'chirilgan) subscriptionni QAYTA TIKLAMAYMIZ —
      // foydalanuvchi telefon raqamini qayta kiritishi shart.
      const activeExisting = await this.prisma.telegramSubscription.findFirst({
        where: { chatId, hospitalId: { not: null }, isActive: true },
        orderBy: { createdAt: 'desc' },
      });

      if (activeExisting) {
        await this.prisma.telegramSubscription.update({
          where: { id: activeExisting.id },
          data: { username }, // faqat username, isActive TEGINMAYMİZ
        });
      }

      await this.sendHome(ctx);
    });

    // ── Til tanlash ───────────────────────────────────────────────────────────
    const showLang = async (ctx: any) => {
      await ctx.reply(LANG_PROMPT, langKeyboard());
    };
    bot.command(['til', 'lang', 'language', 'yazyk'], showLang);
    bot.action(/^lang:(uz|uz-Cyrl|ru)$/, async (ctx) => {
      const locale = (ctx.match as RegExpMatchArray)[1];
      if (!isBotLocale(locale)) return;
      await ctx.answerCbQuery();
      await this.setChatLocale(this.chatIdFromCtx(ctx), locale);
      await withBotLocale(locale, async () => {
        await ctx.editMessageText(bt('k.langSaved')).catch(() => {});
        await this.sendHome(ctx);
      });
    });

    // ── /stop ─────────────────────────────────────────────────────────────────
    bot.command('stop', async (ctx) => {
      await this.prisma.telegramSubscription.updateMany({
        where: { chatId: String(ctx.chat.id) },
        data: { isActive: false },
      });
      await this.access.setReminders({ chatId: String(ctx.chat.id) }, false);
      await ctx.reply(bt('b.23'));
    });

    // ── Text commands ─────────────────────────────────────────────────────────
    // ── /today | /bugun ───────────────────────────────────────────────────────
    const handleToday = async (ctx: any) => {
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      const { text, keyboard } = await this.buildTodaySummary(hospitalId);
      await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
    };
    bot.command('today', handleToday);
    bot.command('bugun', handleToday);

    // ── /absent | /kechikganlar | /kelmaganlar ────────────────────────────────
    const handleAbsent = async (ctx: any) => {
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await ctx.reply(await this.buildNotCheckedInList(hospitalId), {
        parse_mode: 'HTML',
      });
    };
    bot.command('absent', handleAbsent);
    bot.command('kechikganlar', handleAbsent);
    bot.command('kelmaganlar', handleAbsent);

    // ── /week | /haftalik ─────────────────────────────────────────────────────
    const handleWeek = async (ctx: any) => {
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await ctx.reply(await this.buildWeeklyReport(hospitalId), {
        parse_mode: 'HTML',
      });
    };
    bot.command('week', handleWeek);
    bot.command('haftalik', handleWeek);

    // ── /month | /oylik | /hisobot ────────────────────────────────────────────
    const handleMonth = async (ctx: any) => {
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      const now = new Date();
      await ctx.reply(
        await this.buildMonthlyReport(
          now.getMonth() + 1,
          now.getFullYear(),
          hospitalId,
        ),
        { parse_mode: 'HTML' },
      );
    };
    bot.command('month', handleMonth);
    bot.command('oylik', handleMonth);
    bot.command('hisobot', handleMonth);

    // ── /yordam | /help ───────────────────────────────────────────────────────
    const handleHelp = async (ctx: any) => {
      const chatId = this.chatIdFromCtx(ctx);
      const key: BotKey = (await this.getLinkedHospital(chatId))
        ? 'k.helpManager'
        : (await this.access.personalLinksOf(chatId)).length
          ? 'k.helpEmployee'
          : 'k.helpGuest';
      await ctx.reply(bt(key), { parse_mode: 'HTML' });
    };
    bot.command('yordam', handleHelp);
    bot.command('help', handleHelp);

    // ── Pastki menyu: tugma matni (istalgan tilda) → amal ────────────────────
    const MENU: [BotKey, (ctx: any) => Promise<unknown>][] = [
      ['k.today', handleToday],
      ['k.absent', handleAbsent],
      ['k.week', handleWeek],
      ['k.month', handleMonth],
      ['k.subscription', (ctx) => showSubscription(ctx)],
      ['k.settings', (ctx) => showSettings(ctx)],
      ['k.myToday', (ctx) => showMyToday(ctx)],
      ['k.mySettings', (ctx) => showMySettings(ctx)],
      ['k.lang', (ctx) => showLang(ctx)],
      ['k.help', handleHelp],
      // Pastki tugmalarni yopadi; /start yoki «Menyu» (buyruqlar) qaytaradi
      ['k.hide', (ctx) => ctx.reply(bt('k.hidden'), Markup.removeKeyboard())],
    ];
    bot.on('text', async (ctx, next) => {
      const text = ctx.message.text.trim();
      const hit = MENU.find(([key]) => matchesBotKey(text, key));
      return hit ? hit[1](ctx) : next();
    });

    // ── Inline button: main actions ───────────────────────────────────────────
    bot.action('cmd_today', async (ctx) => {
      await ctx.answerCbQuery();
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      const { text, keyboard } = await this.buildTodaySummary(hospitalId);
      await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
    });

    bot.action('cmd_absent', async (ctx) => {
      await ctx.answerCbQuery();
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await ctx.reply(await this.buildNotCheckedInList(hospitalId), {
        parse_mode: 'HTML',
      });
    });

    bot.action('cmd_week', async (ctx) => {
      await ctx.answerCbQuery();
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await ctx.reply(await this.buildWeeklyReport(hospitalId), {
        parse_mode: 'HTML',
      });
    });

    bot.action('cmd_month', async (ctx) => {
      await ctx.answerCbQuery();
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      const now = new Date();
      await ctx.reply(
        await this.buildMonthlyReport(
          now.getMonth() + 1,
          now.getFullYear(),
          hospitalId,
        ),
        { parse_mode: 'HTML' },
      );
    });

    // ── OBUNA: holat ko'rsatish ───────────────────────────────────────────────
    const showSubscription = async (ctx: any) => {
      await ack(ctx);
      const chatId = this.chatIdFromCtx(ctx);
      const linked = await this.getLinkedHospital(chatId);
      if (!linked) return ctx.reply(bt('b.30'));

      const empCount = await this.prisma.employee.count({
        where: { hospitalId: linked.id, firedAt: null },
      });

      // Obuna holati — to'lovlar qoplamasi bo'yicha (qo'lda kiritilgan va
      // Telegram to'lovlari birga, yillik to'lov 12 oyni qoplaydi)
      const state = await this.billing.getState(linked.id);
      const customMonthly = toCustom(linked.customMonthlyPrice);
      // Yangi to'lov doim amaldagi narxda (eski oylar uchun ham) — SubscriptionBillingService bilan bir xil
      const pricing = getStaffPricing(empCount, { customMonthly });
      const annualPricing = pricing;
      const fmtDate = (d: Date) =>
        d.toLocaleDateString(intlOf(), { timeZone: 'Asia/Tashkent' });
      const subLine =
        state.paidThrough && state.paidThrough.getTime() >= Date.now()
          ? bt('b.31', { v1: fmtDate(state.paidThrough) })
          : state.overduePeriods.length
            ? bt('b.32', {
                v1: state.overduePeriods
                  .map((p) => coverageText(p, 1))
                  .join(', '),
              })
            : bt('b.33');
      const nextLine = bt('b.34', { v1: coverageText(state.nextPeriod, 1) });

      if (pricing.negotiated) {
        await ctx.reply(
          bt('b.35') +
            `🏥 ${linked.name}\n` +
            bt('b.36', { empCount }) +
            `${subLine}\n\n` +
            bt('b.37') +
            bt('b.38'),
          {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([
              [Markup.button.callback(bt('b.39'), 'cmd_back')],
            ]),
          },
        );
        return;
      }

      const monthlyTotal = pricing.monthlyTotal!;
      const annualTotal = annualPricing.annualTotal ?? pricing.annualTotal!;
      const saving = monthlyTotal * 12 - annualTotal;
      const breakdownLine =
        (pricing.isFlat
          ? bt('b.40', { v1: monthlyTotal.toLocaleString() })
          : bt('b.42', {
              empCount,
              v1: pricing.perEmployeeMonthly!.toLocaleString(),
              v2: monthlyTotal.toLocaleString(),
            })) +
        (annualPricing.isFlat || annualPricing.perEmployeeAnnual == null
          ? bt('b.41', { v1: annualTotal.toLocaleString() })
          : bt('b.43', {
              empCount,
              v1: annualPricing.perEmployeeAnnual.toLocaleString(),
              v2: annualTotal.toLocaleString(),
            }));

      await ctx.reply(
        bt('b.35') +
          `🏥 ${linked.name}\n` +
          bt('b.36', { empCount }) +
          `${subLine}\n${nextLine}\n\n` +
          bt('b.44', { planLabel: planText(pricing.planLabel) }) +
          breakdownLine +
          bt('n.save', { sum: saving.toLocaleString() }),
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback(
                bt('b.45', { v1: monthlyTotal.toLocaleString() }),
                `pay_monthly:${linked.id}`,
              ),
            ],
            [
              Markup.button.callback(
                bt('b.46', { v1: annualTotal.toLocaleString() }),
                `pay_annual:${linked.id}`,
              ),
            ],
            [Markup.button.callback(bt('b.39'), 'cmd_back')],
          ]),
        },
      );
    };
    bot.action('cmd_subscription', showSubscription);

    // ── TO'LOV: invoice yuborish ─────────────────────────────────────────────
    const sendSubscriptionInvoice = async (
      ctx: any,
      hospitalId: string,
      type: 'MONTHLY' | 'ANNUAL',
    ) => {
      const paymentToken = this.config.get<string>('TELEGRAM_PAYMENT_TOKEN');
      if (!paymentToken) return ctx.reply(bt('b.47'));

      const hospital = await this.prisma.hospital.findUnique({
        where: { id: hospitalId },
        select: { name: true, logoUrl: true },
      });
      if (!hospital) return;

      // Summa, qoplanadigan oylar va invoys yozuvi — serverda (SubscriptionBillingService)
      const inv = await this.billing.createInvoice(
        hospitalId,
        this.chatIdFromCtx(ctx),
        type,
      );
      if ('reason' in inv) {
        if (inv.reason === 'NEGOTIATED') {
          return ctx.reply(bt('b.48') + bt('b.49'));
        }
        return ctx.reply(bt('b.50'));
      }

      const { pricing } = inv;
      const isMonthly = type === 'MONTHLY';
      const title = isMonthly ? bt('b.51') : bt('b.52');
      const perUnitLabel = isMonthly
        ? pricing.perEmployeeMonthly
        : pricing.perEmployeeAnnual;
      const coverage = coverageText(inv.startPeriod, inv.months);
      const descriptionLine =
        `${hospital.name} — ${coverage}\n` +
        (pricing.isFlat
          ? bt('b.53', { planLabel: planText(pricing.planLabel) })
          : bt('b.54', {
              employeeCount: inv.employeeCount,
              v1: perUnitLabel!.toLocaleString(),
            }));

      try {
        // Telegraf v4: sendInvoice BITTA obyekt qabul qiladi. Ilgari eski
        // (v3) pozitsion argumentlar bilan chaqirilardi — Telegram'ga `title`
        // umuman bormasdi: "400: parameter "title" is required".
        const invoice: NewInvoiceParameters = {
          title,
          description: descriptionLine,
          payload: inv.payload, // "inv:<id>" — summa/muddat serverdagi yozuvdan olinadi
          provider_token: paymentToken,
          currency: 'UZS',
          prices: [
            {
              label: coverage,
              // Telegram eng kichik birlikda kutadi: UZS exp=2 → so'm × 100
              amount: inv.amountMinor,
            },
          ],
          photo_url: this.invoicePhotoUrl(hospital.logoUrl),
          need_name: false,
          need_phone_number: false,
        };
        await (ctx as Context).replyWithInvoice(invoice);
      } catch (e) {
        // Masalan summa to'lov tizimi chegarasidan katta — invoys ochiq qolmasin
        const msg = e instanceof Error ? e.message : String(e);
        this.logger.error(
          `Invoys yuborilmadi (invoice=${inv.invoiceId}, ${inv.amountSom} so'm): ${msg}` +
            (msg.includes('PAYMENT_PROVIDER_INVALID')
              ? " — TELEGRAM_PAYMENT_TOKEN shu botga tegishli emas yoki bekor qilingan. BotFather → HR bot (TELEGRAM_BOT_TOKEN egasi) → Payments'dan olingan tokenni qo'ying."
              : ''),
        );
        await this.billing.cancelInvoice(inv.invoiceId).catch(() => undefined);
        await ctx.reply(bt('b.55'));
      }
    };

    bot.action(/^pay_(monthly|annual)(?::(.+))?$/, async (ctx) => {
      await ctx.answerCbQuery();
      const type = ctx.match[1].toUpperCase() as 'MONTHLY' | 'ANNUAL';
      // Tugmadagi hospitalId — foydalanuvchi ko'rgan "Obuna" xabaridagi
      // muassasa (chat bir nechta muassasaga ulangan bo'lishi mumkin).
      // XAVFSIZLIK: unga faqat shu chatning FAOL ulanishi bo'lsa ishoniladi;
      // aks holda (eski tugma) — chatning asosiy muassasasi.
      const requested = ctx.match[2];
      let hospitalId: string | null = null;
      if (requested) {
        const sub = await this.prisma.telegramSubscription.findFirst({
          where: {
            chatId: this.chatIdFromCtx(ctx),
            hospitalId: requested,
            isActive: true,
          },
          select: { hospitalId: true },
        });
        hospitalId = sub?.hospitalId ?? null;
      }
      hospitalId ??= await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await sendSubscriptionInvoice(ctx, hospitalId, type);
    });

    // ── PRE-CHECKOUT: invoys va summani tekshirish ───────────────────────────
    // Ilgari har qanday so'rov tekshiruvsiz tasdiqlanardi.
    bot.on('pre_checkout_query', async (ctx) => {
      const q = ctx.preCheckoutQuery;
      try {
        const res = await this.billing.validatePreCheckout({
          payload: q.invoice_payload,
          currency: q.currency,
          totalAmount: q.total_amount,
        });
        if ('reason' in res)
          await ctx.answerPreCheckoutQuery(
            false,
            res.reason === 'PAID' && res.startPeriod
              ? bt('p.paid', {
                  v1: coverageText(res.startPeriod, res.months ?? 1),
                })
              : res.reason === 'INACTIVE'
                ? bt('p.inactive')
                : bt('p.stale'),
          );
        else await ctx.answerPreCheckoutQuery(true);
      } catch (e) {
        this.logger.error(
          `pre_checkout tekshiruvi xatosi: ${e instanceof Error ? e.message : String(e)}`,
        );
        await ctx.answerPreCheckoutQuery(false, bt('b.56'));
      }
    });

    // ── MUVAFFAQIYATLI TO'LOV (idempotent) ───────────────────────────────────
    bot.on('message', async (ctx: any, next: () => Promise<void>) => {
      const payment = ctx.message?.successful_payment;
      if (!payment) return next(); // text va boshqa xabarlarni on('text') ga o'tkazish

      let result: Awaited<
        ReturnType<SubscriptionBillingService['recordSuccessfulPayment']>
      >;
      try {
        result = await this.billing.recordSuccessfulPayment({
          payload: payment.invoice_payload,
          currency: payment.currency,
          totalAmount: payment.total_amount,
          telegramChargeId: payment.telegram_payment_charge_id,
          providerChargeId: payment.provider_payment_charge_id,
          chatId: String(ctx.chat.id),
          payerName: ctx.from?.first_name || 'Foydalanuvchi',
        });
      } catch (e) {
        // Pul yechilgan, lekin yozib bo'lmadi. Xom ma'lumot log'da qoladi
        // (qayta urinishlar ham muvaffaqiyatsiz bo'lsa, operator shundan
        // qo'lda kiritadi). Xato qayta tashlanadi — webhook 500 qaytaradi va
        // Telegram yangilanishni qayta yuboradi; yozish idempotent
        // (telegramPaymentId UNIQUE), shuning uchun ikki marta yozilmaydi.
        this.logger.error(
          `TO'LOV YOZILMADI: chat=${ctx.chat?.id} charge=${payment.telegram_payment_charge_id} ` +
            `provider=${payment.provider_payment_charge_id} payload=${payment.invoice_payload} ` +
            `amount=${payment.total_amount} ${payment.currency}: ${e instanceof Error ? e.message : String(e)}`,
        );
        throw e;
      }

      if (result.status === 'UNKNOWN_INVOICE') {
        await ctx.reply(bt('b.57'));
        return;
      }

      const validLine = result.validUntil
        ? bt('b.58', {
            v1: result.validUntil.toLocaleDateString(intlOf(), {
              timeZone: 'Asia/Tashkent',
            }),
          })
        : '';
      await ctx.reply(
        bt('b.59', {
          v1:
            result.status === 'DUPLICATE' ? bt('p.duplicate') : bt('p.success'),
        }) +
          `🏥 ${result.hospitalName}\n` +
          bt('b.60', { v1: result.amountSom.toLocaleString() }) +
          bt('b.61', {
            coverage: result.period
              ? coverageText(result.period, result.months)
              : result.coverage,
          }) +
          (result.employeeCount != null
            ? bt('b.62', { employeeCount: result.employeeCount })
            : '') +
          validLine +
          bt('b.63'),
        { parse_mode: 'HTML', ...managerMenu() },
      );
    });

    const showSettings = async (ctx: any) => {
      await ack(ctx);
      const chatId = this.chatIdFromCtx(ctx);
      const linked = await this.getLinkedHospital(chatId);
      if (linked) {
        await ctx.reply(
          bt('b.64') + bt('b.65', { name: linked.name }) + bt('b.66'),
          {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([
              [Markup.button.callback(bt('k.lang'), 'cmd_lang')],
              [Markup.button.callback(bt('b.67'), 'cmd_unlink')],
              [Markup.button.callback(bt('b.39'), 'cmd_back')],
            ]),
          },
        );
      }
    };
    bot.action('cmd_settings', showSettings);

    bot.action('cmd_unlink', async (ctx) => {
      await ctx.answerCbQuery();
      const chatId = this.chatIdFromCtx(ctx);
      await this.prisma.telegramSubscription.updateMany({
        where: { chatId },
        data: { isActive: false },
      });
      await ctx.reply(bt('b.68'), { ...guestMenu() });
    });

    bot.action('cmd_back', async (ctx) => {
      await ctx.answerCbQuery();
      await this.sendHome(ctx);
    });

    // ── "Kechikaman" xabari: rahbar tugmasi ───────────────────────────────
    // XAVFSIZLIK: tasdiqlash huquqi chat obunasidan (muassasa) olinadi;
    // xabar boshqa muassasaniki bo'lsa servis rad etadi.
    bot.action(
      /^(notice|swap|openshift)_(ok|no):([0-9a-f-]{36})$/,
      async (ctx) => {
        const [, kind, verb, id] = ctx.match as RegExpMatchArray;
        const handler = this.decisionHandlers.get(kind as DecisionKind);
        const sub = await this.getSubscriberByChatId(this.chatIdFromCtx(ctx));
        if (!sub?.hospitalId || !handler) {
          await ctx.answerCbQuery(bt('b.70'));
          return;
        }
        const result = await handler(
          id,
          verb === 'ok' ? 'APPROVED' : 'REJECTED',
          {
            hospitalId: sub.hospitalId,
            employeeId: sub.employeeId ?? null,
          },
        );
        await ctx.answerCbQuery(result.slice(0, 190));
        const msg: any = (ctx.callbackQuery as any)?.message;
        if (msg?.text) {
          await ctx
            .editMessageText(`${esc(msg.text)}\n\n<b>${esc(result)}</b>`, {
              parse_mode: 'HTML',
            })
            .catch(() => {});
        } else {
          await ctx.editMessageReplyMarkup(undefined).catch(() => {});
        }
      },
    );

    // ── Xodimning shaxsiy tugmalari (bo'sh smena: Olaman / Yo'q) ──────────
    // XAVFSIZLIK: kim bosgani chat ID orqali aniqlanadi; servis taklif aynan
    // shu chatga bog'langan xodimga yuborilganini tekshiradi.
    bot.action(/^oshift_(take|skip):([0-9a-f-]{36})$/, async (ctx) => {
      const [, verb, id] = ctx.match as RegExpMatchArray;
      const handler = this.employeeActionHandlers.get('openshift');
      if (!handler) {
        await ctx.answerCbQuery(bt('b.71'));
        return;
      }
      const result = await handler(
        id,
        verb as 'take' | 'skip',
        this.chatIdFromCtx(ctx),
      );
      await ctx.answerCbQuery(result.slice(0, 190));
      const msg: any = (ctx.callbackQuery as any)?.message;
      if (msg?.text) {
        await ctx
          .editMessageText(`${esc(msg.text)}\n\n<b>${esc(result)}</b>`, {
            parse_mode: 'HTML',
          })
          .catch(() => {});
      } else {
        await ctx.editMessageReplyMarkup(undefined).catch(() => {});
      }
    });

    // ── Xodim menyusi ──────────────────────────────────────────────────────
    const showMyToday = async (ctx: any) => {
      await ack(ctx);
      await ctx.reply(await this.buildMyToday(this.chatIdFromCtx(ctx)), {
        parse_mode: 'HTML',
      });
    };
    bot.action('cmd_my_today', showMyToday);

    const showMySettings = async (ctx: any) => {
      await ack(ctx);
      const links = await this.access.personalLinksOf(this.chatIdFromCtx(ctx));
      if (!links.length) return this.sendLinkPrompt(ctx);
      await ctx.reply(bt('k.mySettingsText'), {
        parse_mode: 'HTML',
        ...employeeKeyboard(links.some((l) => l.telegramReminders)),
      });
    };
    bot.action('cmd_lang', async (ctx) => {
      await ack(ctx);
      await showLang(ctx);
    });

    bot.action('cmd_my_reminders', async (ctx) => {
      await ctx.answerCbQuery();
      const chatId = this.chatIdFromCtx(ctx);
      const links = await this.access.personalLinksOf(chatId);
      if (!links.length) return this.sendLinkPrompt(ctx);
      const next = !links.some((l) => l.telegramReminders);
      await this.access.setReminders({ chatId }, next);
      await ctx.reply(next ? bt('b.72') : bt('b.73'), {
        ...employeeKeyboard(next),
      });
    });

    bot.action('cmd_my_unlink', async (ctx) => {
      await ctx.answerCbQuery();
      await this.access.unlinkPersonal({ chatId: this.chatIdFromCtx(ctx) });
      await ctx.reply(bt('b.74'), { ...guestMenu() });
    });

    bot.action('cmd_link', async (ctx) => {
      await ctx.answerCbQuery();
      await this.sendLinkPrompt(ctx);
    });

    // ── Inline button: today came/not-came detail lists ───────────────────────
    // Eski xabarlardagi `cmd_came:<id>` tugmalari ham ishlashi uchun regex
    // ':<...>' qismini qabul qiladi, lekin uni E'TIBORGA OLMAYDI — shifoxona
    // doim chat obunasidan olinadi.
    bot.action(/^cmd_came(?::.*)?$/, async (ctx) => {
      await ctx.answerCbQuery();
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await ctx.reply(await this.buildCameList(hospitalId), {
        parse_mode: 'HTML',
      });
    });

    bot.action(/^cmd_notcame(?::.*)?$/, async (ctx) => {
      await ctx.answerCbQuery();
      const hospitalId = await this.requireLinkedHospitalId(ctx);
      if (!hospitalId) return;
      await ctx.reply(await this.buildNotCheckedInList(hospitalId), {
        parse_mode: 'HTML',
      });
    });

    // ── Ulanish: Telegram tasdiqlagan raqam (contact) ────────────────────────
    bot.on('contact', async (ctx) => {
      const chatId = String(ctx.chat.id);
      const contact = ctx.message.contact;

      if (ctx.chat.type !== 'private') return;

      // Faqat O'Z raqamini ulashgan bo'lishi shart — boshqa kontaktni
      // "forward" qilib ulanib bo'lmaydi.
      if (!contact?.user_id || contact.user_id !== ctx.from?.id) {
        await ctx.reply(bt('b.75'), contactKeyboard());
        return;
      }

      const candidates = await this.access.findLinkCandidates(
        contact.phone_number,
      );
      // Raqam egasi Telegram tomonidan tasdiqlangan — shu raqamli barcha
      // xodim profillari shaxsiy eslatmalar uchun shu chatga bog'lanadi.
      const personal = await this.access.linkPersonalByPhone(
        contact.phone_number,
        chatId,
      );
      const announceLinked = () =>
        this.notifyPersonalLinked(personal.map((p) => p.employeeId));

      if (!candidates.length) {
        if (personal.length) {
          this.logger.log(
            `Telegram (xodim) ulandi: chat=${chatId} profiles=${personal.length}`,
          );
          await ctx.reply(linkedText(personal), {
            parse_mode: 'HTML',
            ...employeeMenu(),
          });
          announceLinked();
          return;
        }
        // Hech qanday ism/muassasa/rol oshkor qilinmaydi.
        this.logger.warn(`Telegram ulanish rad etildi: chat=${chatId}`);
        await ctx.reply(bt('b.77') + bt('b.78') + bt('b.79'), guestMenu());
        return;
      }

      if (candidates.length === 1) {
        await this.completeLink(ctx, candidates[0]);
        announceLinked();
        return;
      }

      // Raqam egasi Telegram tomonidan tasdiqlangan — unga o'z muassasalari
      // ro'yxatini ko'rsatish xavfsiz.
      this.pendingChoices.set(chatId, {
        candidates,
        expiresAt: Date.now() + 10 * 60_000,
      });
      await ctx.reply(bt('b.80'), Markup.removeKeyboard());
      await ctx.reply(
        bt('b.81'),
        Markup.inlineKeyboard(
          candidates.map((c, i) => [
            Markup.button.callback(`🏥 ${c.hospitalName}`, `link_pick:${i}`),
          ]),
        ),
      );
      announceLinked();
    });

    bot.action(/^link_pick:(\d+)$/, async (ctx) => {
      await ctx.answerCbQuery();
      const chatId = this.chatIdFromCtx(ctx);
      const pending = this.pendingChoices.get(chatId);
      const index = Number((ctx.match as RegExpMatchArray)[1]);
      const candidate =
        pending && pending.expiresAt > Date.now()
          ? pending.candidates[index]
          : undefined;
      this.pendingChoices.delete(chatId);
      if (!candidate) {
        await this.sendLinkPrompt(ctx, bt('b.82'));
        return;
      }
      await this.completeLink(ctx, candidate);
    });

    // ── Matn: eski usul (raqamni yozish) endi ishlamaydi ─────────────────────
    bot.on('text', async (ctx) => {
      const chatId = String(ctx.chat.id);
      const text = ctx.message.text.trim();
      if (text.startsWith('/')) return;

      const digits = text.replace(/\D/g, '');
      if (digits.length < 9) return;
      if (await this.getLinkedHospital(chatId)) return;

      await this.sendLinkPrompt(ctx, bt('b.83'));
    });
  }

  // ─── Chat tili ───────────────────────────────────────────────────────────
  // shortcut: kesh cheklanmagan — chatlar soni yuzlab; minglab bo'lsa LRU kerak
  private readonly localeCache = new Map<string, BotLocale | null>();

  private async savedLocale(chatId: string): Promise<BotLocale | null> {
    if (this.localeCache.has(chatId))
      return this.localeCache.get(chatId) ?? null;
    // til topilmasa ham bot ishlayveradi (DB xatosi, migratsiya qilinmagan jadval)
    const row = await Promise.resolve()
      .then(() => this.prisma.telegramChat.findUnique({ where: { chatId } }))
      .catch(() => null);
    const locale = row && isBotLocale(row.locale) ? row.locale : null;
    this.localeCache.set(chatId, locale);
    return locale;
  }

  private async setChatLocale(chatId: string, locale: BotLocale) {
    await Promise.resolve()
      .then(() =>
        this.prisma.telegramChat.upsert({
          where: { chatId },
          create: { chatId, locale },
          update: { locale },
        }),
      )
      .catch((e) => this.logger.warn(`Chat tilini saqlab bo'lmadi: ${e}`));
    this.localeCache.set(chatId, locale);
  }

  /** Bildirishnoma yuborishda: chat tili (tanlanmagan bo'lsa — o'zbekcha) */
  async localeOfChat(chatId: string): Promise<BotLocale> {
    return (await this.savedLocale(chatId)) ?? DEFAULT_BOT_LOCALE;
  }

  /**
   * To'lov oynasidagi rasm: muassasa logosi (yuklangan bo'lsa), aks holda
   * StaffPlusPRO logosi. Telegram rasmni o'zi yuklaydi — faqat ochiq https manzil.
   */
  private invoicePhotoUrl(logoUrl?: string | null): string {
    const fallback = 'https://clinicuk24.com/icons/icon-512x512.png';
    if (!logoUrl) return fallback;
    if (logoUrl.startsWith('https://')) return logoUrl;
    try {
      // Backend'ning ochiq manzili (masalan https://api.clinicuk24.com)
      const origin = new URL(
        this.config.get<string>('TELEGRAM_WEBHOOK_URL') ?? '',
      ).origin;
      return origin.startsWith('https://') && logoUrl.startsWith('/')
        ? origin + logoUrl
        : fallback;
    } catch {
      return fallback;
    }
  }

  /** fn ni chat tanlagan tilda ishga tushiradi */
  async inChat<T>(chatId: string, fn: () => T): Promise<T> {
    return withBotLocale(await this.localeOfChat(chatId), fn);
  }

  /**
   * Obunachilarni tili bo'yicha guruhlab, fn ni har bir guruh uchun o'sha
   * tilda ishga tushiradi — matn guruhga bir marta yasaladi (ko'pi bilan 3 marta).
   */
  private async perLocale<S extends { chatId: string }>(
    subs: S[],
    fn: (group: S[]) => Promise<unknown>,
  ): Promise<void> {
    const groups = new Map<BotLocale, S[]>();
    for (const sub of subs) {
      const l = await this.localeOfChat(sub.chatId);
      groups.set(l, [...(groups.get(l) ?? []), sub]);
    }
    for (const [l, g] of groups) await withBotLocale(l, () => fn(g));
  }

  /** Bosh ekran: holatga mos salom va pastki doimiy menyu */
  private async sendHome(ctx: any) {
    const chatId = this.chatIdFromCtx(ctx);
    const name = esc(ctx.from?.first_name || bt('b.15'));
    const linked = await this.getLinkedHospital(chatId);
    if (linked) {
      await ctx.reply(
        bt('k.homeManager', { name, hospital: esc(linked.name) }),
        { parse_mode: 'HTML', ...managerMenu() },
      );
      return;
    }
    const personal = await this.access.personalLinksOf(chatId);
    if (personal.length) {
      await ctx.reply(
        bt('k.homeEmployee', {
          name,
          hospitals: personal
            .map((p) => `🏥 ${esc(p.hospital?.name ?? '—')}`)
            .join('\n'),
        }),
        { parse_mode: 'HTML', ...employeeMenu() },
      );
      return;
    }
    if (ctx.chat?.type && ctx.chat.type !== 'private') {
      await ctx.reply(bt('b.84'));
      return;
    }
    await ctx.reply(bt('k.homeGuest', { name }) + '\n\n' + linkInstructions(), {
      parse_mode: 'HTML',
      ...guestMenu(),
    });
  }

  private async sendLinkPrompt(ctx: any, prefix?: string) {
    if (ctx.chat?.type && ctx.chat.type !== 'private') {
      await ctx.reply(bt('b.84'));
      return;
    }
    await ctx.reply((prefix ? `${prefix}\n\n` : '') + linkInstructions(), {
      parse_mode: 'HTML',
      ...contactKeyboard(),
    });
  }

  private async completeLink(ctx: any, candidate: BotLinkCandidate) {
    const chatId = this.chatIdFromCtx(ctx);
    const username = ctx.from?.username || ctx.from?.first_name || '';
    const linked = await this.access.linkChat(chatId, username, candidate);
    if (!linked) {
      await ctx.reply(bt('b.85'), guestMenu());
      return;
    }
    this.logger.log(
      `Telegram ulandi: chat=${chatId} → ${candidate.hospitalName} (${candidate.fullName})`,
    );
    await ctx.reply(
      bt('b.86', { hospitalName: candidate.hospitalName }) +
        `👤 ${candidate.fullName}\n\n` +
        bt('b.87'),
      { parse_mode: 'HTML', ...managerMenu() },
    );
  }

  // ─── Shaxsiy ulanish (mobil ilova havolasi) ─────────────────────────────────
  private async handleAppLink(ctx: any, token: string) {
    const chatId = this.chatIdFromCtx(ctx);
    const res = await this.access.consumeLinkToken(token, chatId);
    if (res === 'expired' || res === 'invalid') {
      await ctx.reply(res === 'expired' ? bt('b.88') : bt('b.89'));
      return;
    }
    this.logger.log(
      `Telegram (ilova) ulandi: chat=${chatId} employee=${res.employeeId}`,
    );
    await ctx.reply(linkedText([res]), {
      parse_mode: 'HTML',
      ...employeeMenu(),
    });
    this.notifyPersonalLinked([res.employeeId]);
  }

  /**
   * Xodim Telegramni ulagach yuboriladigan narsalar uchun (masalan, ulanishdan
   * oldin e'lon qilingan bo'sh smena takliflari — ular faqat e'lon paytida
   * yuboriladi va ilgari ulangan xodimga umuman yetib bormasdi).
   */
  onPersonalLinked(fn: (employeeIds: string[]) => Promise<unknown>) {
    this.personalLinkListeners.push(fn);
  }

  private notifyPersonalLinked(employeeIds: string[]) {
    if (!employeeIds.length) return;
    for (const fn of this.personalLinkListeners) {
      void fn(employeeIds).catch((e) =>
        this.logger.warn(
          `Ulanishdan keyingi xabarlar yuborilmadi: ${e?.message ?? e}`,
        ),
      );
    }
  }

  registerEmployeeActionHandler(
    kind: EmployeeActionKind,
    fn: EmployeeActionHandler,
  ) {
    this.employeeActionHandlers.set(kind, fn);
  }

  /** Bo'sh smena taklifi — xodimning shaxsiy chatiga "Olaman / Yo'q" tugmalari bilan. */
  async sendOpenShiftOffer(
    chatId: string,
    html: BotMsg,
    openShiftId: string,
  ): Promise<boolean> {
    if (!this.bot) return false;
    try {
      await this.inChat(chatId, () =>
        this.bot.telegram.sendMessage(chatId, renderMsg(html), {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback(bt('b.90'), `oshift_take:${openShiftId}`),
              Markup.button.callback(bt('b.91'), `oshift_skip:${openShiftId}`),
            ],
          ]),
        }),
      );
      return true;
    } catch (e: any) {
      this.logger.warn(
        `Bo'sh smena taklifi yuborilmadi (${chatId}): ${e?.message ?? e}`,
      );
      return false;
    }
  }

  registerDecisionHandler(kind: DecisionKind, fn: DecisionHandler) {
    this.decisionHandlers.set(kind, fn);
  }

  /** Muassasa rahbarlariga (HR-bot obunachilari) tasdiqlash tugmalari bilan xabar */
  async sendDecisionRequest(
    hospitalId: string,
    html: BotMsg,
    kind: DecisionKind,
    id: string,
    labels: () => { ok: string; no: string } = () => ({
      ok: bt('b.92'),
      no: bt('b.93'),
    }),
  ): Promise<void> {
    if (!this.bot) return;
    const subs = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId,
      },
      select: { chatId: true },
    });
    await this.perLocale(subs, async (group) => {
      const l = labels();
      const text = renderMsg(html);
      const kb = Markup.inlineKeyboard([
        [
          Markup.button.callback(l.ok, `${kind}_ok:${id}`),
          Markup.button.callback(l.no, `${kind}_no:${id}`),
        ],
      ]);
      await Promise.allSettled(
        group.map((sub) =>
          this.bot.telegram
            .sendMessage(sub.chatId, text, { parse_mode: 'HTML', ...kb })
            .catch((e) =>
              this.logger.warn(
                `Decision request failed for ${sub.chatId}: ${e?.message ?? e}`,
              ),
            ),
        ),
      );
    });
  }

  /** Rahbarlarga "Kechikaman" xabari — tasdiqlash/rad etish tugmalari bilan */
  async notifyAttendanceNotice(n: {
    id: string;
    hospitalId: string;
    employeeName: string;
    position?: string | null;
    department?: string | null;
    delayMinutes: number;
    reason: string;
    /** sabab kodi (TRAFFIC…) — chat tilida yoziladi */
    reasonCode?: string | null;
    comment?: string | null;
    shiftStart?: string | null;
  }): Promise<void> {
    const reasonOf = () => {
      const k = `an.r.${n.reasonCode}`;
      return n.reasonCode && hasBotKey(k) ? bt(k) : n.reason;
    };
    const text = () =>
      bt('b.94') +
      `👤 <b>${esc(n.employeeName)}</b>${n.position ? ` — ${esc(n.position)}` : ''}\n` +
      (n.department ? `🏢 ${esc(n.department)}\n` : '') +
      (n.shiftStart
        ? bt('k.noticeDelayShift', { min: n.delayMinutes, shift: n.shiftStart })
        : bt('k.noticeDelay', { min: n.delayMinutes })) +
      `📝 ${esc(reasonOf())}${n.comment ? ` — «${esc(n.comment)}»` : ''}\n\n` +
      bt('b.95');
    await this.sendDecisionRequest(n.hospitalId, text, 'notice', n.id, () => ({
      ok: bt('b.96'),
      no: bt('b.93'),
    }));
  }

  getBotUsername(): string | null {
    return this.botUsername;
  }

  /**
   * Xodimning shaxsiy chatiga xabar. Xodim botni bloklagan bo'lsa (403) —
   * eslatmalar o'chiriladi, keyingi daqiqalarda qayta urinilmaydi.
   */
  async sendPersonal(chatId: string, html: BotMsg): Promise<boolean> {
    if (!this.bot) return false;
    try {
      const text = await this.inChat(chatId, () => renderMsg(html));
      await this.bot.telegram.sendMessage(chatId, text, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      });
      return true;
    } catch (e: any) {
      const code = e?.response?.error_code ?? e?.code;
      if (code === 403) {
        await this.access.setReminders({ chatId }, false).catch(() => {});
        this.logger.warn(
          `Xodim botni bloklagan — eslatmalar o'chirildi: chat=${chatId}`,
        );
      } else {
        this.logger.warn(
          `Shaxsiy xabar yuborilmadi (${chatId}): ${e?.message ?? e}`,
        );
      }
      return false;
    }
  }

  private personalChat(employee: any): string | null {
    if (!employee?.telegramChatId || employee.telegramReminders === false)
      return null;
    return String(employee.telegramChatId);
  }

  /** Kelish/ketish qayd etilganda xodimning o'ziga (terminal va ilova uchun umumiy) */
  async notifyEmployeeAttendance(
    employee: any,
    action: 'CHECK_IN' | 'CHECK_OUT',
    attendance: any,
    opts: { place?: string | null; night?: boolean } = {},
  ): Promise<void> {
    const chatId = this.personalChat(employee);
    if (!chatId || !attendance) return;
    const at = action === 'CHECK_IN' ? attendance.checkIn : attendance.checkOut;
    if (!at) return;
    const time = new Date(at).toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: TZ,
    });
    // Kechki/tungi smena: kelish 18:00 dan keyin yoki 05:00 dan oldin
    const hour = Number(time.slice(0, 2));
    const night =
      opts.night ?? (action === 'CHECK_IN' && (hour >= 18 || hour < 5));
    const html = () =>
      action === 'CHECK_IN'
        ? checkedInText({
            fullName: employee.fullName,
            time,
            lateMinutes: attendance.lateMinutes,
            place: opts.place,
            night,
          })
        : checkedOutText({
            fullName: employee.fullName,
            time,
            workedMin: attendance.netWorkMin,
            earlyLeaveMin: attendance.earlyLeaveMin,
            overtimeMin: attendance.overtimeMinutes,
          });
    await this.sendPersonal(chatId, html);
  }

  async sendCheckinReminder(
    employee: {
      fullName?: string | null;
      telegramChatId?: string | null;
      telegramReminders?: boolean;
    },
    info: { start: string; shiftName?: string | null; minutesLeft: number },
  ): Promise<boolean> {
    const chatId = this.personalChat(employee);
    if (!chatId) return false;
    return this.sendPersonal(chatId, () =>
      checkinReminderText({ fullName: employee.fullName, ...info }),
    );
  }

  async sendCheckoutDue(
    employee: {
      fullName?: string | null;
      telegramChatId?: string | null;
      telegramReminders?: boolean;
    },
    end: string,
  ): Promise<boolean> {
    const chatId = this.personalChat(employee);
    if (!chatId) return false;
    return this.sendPersonal(chatId, () =>
      checkoutDueText({ fullName: employee.fullName, end }),
    );
  }

  /** Xodim menyusi: "Bugungi smenam" */
  private async buildMyToday(chatId: string): Promise<string> {
    const links = await this.access.personalLinksOf(chatId);
    if (!links.length) return bt('b.97');
    const workDate = DateUtil.startOfDay(new Date());
    const hm = (d?: Date | null) =>
      d
        ? new Date(d).toLocaleTimeString('uz-UZ', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZone: TZ,
          })
        : '—';

    const parts: string[] = [];
    for (const l of links) {
      const [sch, rec] = await Promise.all([
        this.prisma.schedule.findFirst({
          where: { employeeId: l.id, date: workDate },
          include: { shift: true },
        }),
        this.prisma.attendanceRecord.findFirst({
          where: { employeeId: l.id, workDate },
        }),
      ]);
      const shift = sch?.shift
        ? `${esc(sch.shift.name)} · <b>${sch.shift.startTime} – ${sch.shift.endTime}</b>`
        : sch && sch.status !== 'WORKING'
          ? bt('b.98')
          : bt('b.99');
      const status = rec?.checkOut
        ? bt('n.myDone', { in: hm(rec.checkIn), out: hm(rec.checkOut) })
        : rec?.checkIn
          ? bt('n.myAtWork', { in: hm(rec.checkIn) }) +
            (rec.lateMinutes ? bt('n.myLate', { min: rec.lateMinutes }) : '')
          : bt('n.myNotYet');
      parts.push(
        `🏥 <b>${esc(l.hospital?.name ?? '—')}</b>\n📅 ${shift}\n${status}`,
      );
    }
    return parts.join('\n\n');
  }

  // ─── helpers ────────────────────────────────────────────────────────────────
  private chatIdFromCtx(ctx: any): string {
    return String(ctx.chat?.id || ctx.from?.id);
  }

  private async getLinkedHospital(chatId: string) {
    const sub = await this.prisma.telegramSubscription.findFirst({
      where: { chatId, isActive: true, hospitalId: { not: null } },
      include: { hospital: true },
      orderBy: { createdAt: 'desc' },
    });
    return sub?.hospital || null;
  }

  private async getSubscriber(ctx: any) {
    return this.getSubscriberByChatId(String(ctx.chat.id));
  }

  private async getSubscriberByChatId(chatId: string) {
    return this.prisma.telegramSubscription.findFirst({
      where: { chatId, isActive: true, hospitalId: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Chat ulangan shifoxona ID'sini qaytaradi. Chat ulanmagan bo'lsa —
   * "avval ulaning" deb javob beradi va null qaytaradi (handler to'xtashi
   * kerak).
   *
   * XAVFSIZLIK: hisobot/ro'yxat builderlari faqat shu metod bergan ID bilan
   * chaqirilishi shart. Ilgari ulanmagan chat uchun `null` uzatilardi va
   * builderlar filtrni olib tashlab, BARCHA shifoxonalar ma'lumotini
   * qaytarardi.
   */
  private async requireLinkedHospitalId(ctx: any): Promise<string | null> {
    const sub = await this.getSubscriberByChatId(this.chatIdFromCtx(ctx));
    if (sub?.hospitalId) return sub.hospitalId;
    // Xodim (shaxsiy ulanish) menyusini buzmaslik uchun klaviatura yuborilmaydi
    await ctx.reply(bt('b.100'));
    return null;
  }

  // ──────────────────────────────────────────
  // NOTIFY: hodim keldi/ketdi — RASM BILAN
  // ──────────────────────────────────────────
  async notifyAttendance(
    employee: any,
    action: string, // TerminalEventType yoki 'CHECK_IN' | 'CHECK_OUT'
    attendance: any,
    snapshotBuffer?: Buffer,
  ) {
    if (!this.bot) return;

    // Faqat shu kasalxonaga ulangan subscriberlar — null hospitalId'ga yubormaymiz
    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId: employee.hospitalId,
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      const checkTime =
        action === 'CHECK_IN' ? attendance.checkIn : attendance.checkOut;
      const timeStr = new Date(checkTime).toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: TZ,
      });

      let emoji = '✅';
      let actionText = bt('n.came');
      let extra = '';

      if (action === 'CHECK_IN') {
        if (attendance.lateMinutes > 0) {
          emoji = '⚠️';
          extra = bt('b.101', { v1: formatMinutes(attendance.lateMinutes) });
        }
      } else {
        emoji = '🚶';
        actionText = bt('n.left');
        if (attendance.earlyLeaveMin > 0) {
          extra = bt('b.102', { v1: formatMinutes(attendance.earlyLeaveMin) });
        } else if (attendance.overtimeMinutes > 0) {
          extra = bt('b.103', {
            v1: formatMinutes(attendance.overtimeMinutes),
          });
        }
      }

      const caption =
        `${emoji} <b>${employee.fullName}</b> ${actionText}\n` +
        bt('b.104', { timeStr }) +
        bt('b.105', { v1: employee.hospital?.name || '—' }) +
        bt('b.106', { v1: employee.department?.name || '—' }) +
        bt('b.107', { v1: employee.position?.name || '—' }) +
        extra;

      // 1-ustuvorlik: terminal snapshot (real-time yuz rasmi)
      // 2-ustuvorlik: DB dagi saqlab qo'yilgan rasm
      let photoBuffer: Buffer | null = snapshotBuffer || null;
      if (!photoBuffer && employee.photoUrl) {
        const uploadDir = process.env.UPLOAD_DIR || './uploads';
        const filename = (employee.photoUrl as string).replace(
          /^\/uploads\//,
          '',
        );
        const filePath = path.join(uploadDir, filename);
        if (fs.existsSync(filePath)) {
          try {
            photoBuffer = fs.readFileSync(filePath);
          } catch {
            /* skip */
          }
        }
      }

      const photoSource = photoBuffer
        ? {
            source: photoBuffer,
            filename: snapshotBuffer ? 'snapshot.jpg' : 'photo.jpg',
          }
        : null;

      // ⚡ Obunachilarga PARALLEL yuboriladi.
      // Ilgari ketma-ket edi: har bir rasm yuklash 1-3 soniya, 5 obunachida
      // oxirgisi 15 soniya kech olardi.
      await Promise.allSettled(
        subscribers.map(async (sub) => {
          try {
            if (photoSource) {
              await this.bot.telegram.sendPhoto(sub.chatId, photoSource, {
                caption,
                parse_mode: 'HTML',
              });
            } else {
              await this.bot.telegram.sendMessage(sub.chatId, caption, {
                parse_mode: 'HTML',
              });
            }
          } catch (e) {
            this.logger.warn(
              `Failed to send to ${sub.chatId}: ${e instanceof Error ? e.message : String(e)}`,
            );
          }
        }),
      );
    });
  }

  // ──────────────────────────────────────────
  // NOTIFY: mobil GPS + selfie check-in/out
  // ──────────────────────────────────────────

  /**
   * Xodim mobil ilovadan ish joyida check-in/out qilganda directorga xabar yuboradi.
   * Selfie rasm + GPS joylashuv (interaktiv xarita) birgalikda jo'natiladi.
   *
   * @param employee   — employee with hospital, department, position
   * @param action     — 'CHECK_IN' | 'CHECK_OUT'
   * @param attendance — saved AttendanceRecord
   * @param selfieBuffer — optional selfie image buffer
   */
  async notifyMobileCheckin(
    employee: any,
    action: 'CHECK_IN' | 'CHECK_OUT',
    attendance: any,
    selfieBuffer?: Buffer,
  ): Promise<void> {
    if (!this.bot) return;

    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId: employee.hospitalId,
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      // Kasalxona GPS ni olish (masofa hisoblash uchun)
      const hospital = await this.prisma.hospital.findUnique({
        where: { id: employee.hospitalId },
        select: { gpsLat: true, gpsLng: true, name: true },
      });

      const isCheckIn = action === 'CHECK_IN';
      const checkTime = isCheckIn ? attendance.checkIn : attendance.checkOut;
      const timeStr = new Date(checkTime).toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: TZ,
      });

      const emoji = isCheckIn
        ? attendance.lateMinutes > 0
          ? '⚠️'
          : '✅'
        : '🚶';
      const actionText = isCheckIn ? bt('b.108') : bt('b.109');

      let extra = '';
      if (isCheckIn && attendance.lateMinutes > 0) {
        extra = bt('b.101', { v1: formatMinutes(attendance.lateMinutes) });
      } else if (!isCheckIn && attendance.earlyLeaveMin > 0) {
        extra = bt('b.102', { v1: formatMinutes(attendance.earlyLeaveMin) });
      }
      if (isCheckIn && attendance.faceCheckPending) {
        extra += bt('b.110');
      }

      // GPS — check-in uchun gpsLat/gpsLng, check-out uchun checkOutGps*
      const lat = isCheckIn
        ? (attendance.gpsLat ?? null)
        : (attendance.checkOutGpsLat ?? null);
      const lng = isCheckIn
        ? (attendance.gpsLng ?? null)
        : (attendance.checkOutGpsLng ?? null);
      const accuracy = isCheckIn
        ? attendance.gpsAccuracy
        : attendance.checkOutGpsAccuracy;

      // Ish joyi bilan masofa (kasalxona GPS o'rnatilgan bo'lsa)
      let distanceLine = '';
      if (lat && lng && hospital?.gpsLat && hospital?.gpsLng) {
        const meters = haversineMeters(
          lat,
          lng,
          hospital.gpsLat,
          hospital.gpsLng,
        );
        const dist =
          meters < 1000
            ? `${Math.round(meters)} m`
            : `${(meters / 1000).toFixed(1)} km`;
        const inZone = meters <= 250; // 250m tolerance
        distanceLine = bt('b.111', { v1: inZone ? '🟢' : '🔴', dist });
      }

      // Yandex Maps havolasi
      const gpsLine =
        lat && lng ? bt('b.112', { v1: yandexMapLink(lat, lng) }) : '';
      const accuracyLine = accuracy
        ? bt('b.113', { v1: Math.round(accuracy) })
        : '';

      const caption =
        `${emoji} <b>${employee.fullName}</b> ${actionText}\n` +
        bt('b.104', { timeStr }) +
        bt('b.114', { v1: employee.hospital?.name || hospital?.name || '—' }) +
        bt('b.106', { v1: employee.department?.name || '—' }) +
        bt('b.107', { v1: employee.position?.name || '—' }) +
        extra +
        distanceLine +
        gpsLine +
        accuracyLine;

      // Selfie buffer
      let photoBuffer: Buffer | null = selfieBuffer || null;

      // Selfie buffer kelmasa — saqlangan fayldan o'qiymiz
      if (!photoBuffer) {
        const storedUrl = isCheckIn
          ? attendance.selfieUrl
          : (attendance.checkOutSelfieUrl ?? attendance.selfieUrl);
        if (storedUrl) {
          const uploadDir = process.env.UPLOAD_DIR || './uploads';
          const filename = (storedUrl as string).replace(/^\/uploads\//, '');
          const filePath = path.join(uploadDir, filename);
          if (fs.existsSync(filePath)) {
            try {
              photoBuffer = fs.readFileSync(filePath);
            } catch {
              /* skip */
            }
          }
        } else if (employee.photoUrl) {
          const uploadDir = process.env.UPLOAD_DIR || './uploads';
          const filename = (employee.photoUrl as string).replace(
            /^\/uploads\//,
            '',
          );
          const filePath = path.join(uploadDir, filename);
          if (fs.existsSync(filePath)) {
            try {
              photoBuffer = fs.readFileSync(filePath);
            } catch {
              /* skip */
            }
          }
        }
      }

      // Yandex Static Maps rasmi (GPS bor bo'lsa)
      let mapBuffer: Buffer | null = null;
      if (lat && lng) {
        mapBuffer = await fetchImageBuffer(
          yandexStaticMapUrl(lat, lng, isCheckIn ? 'gn' : 'rd'),
        ).catch(() => null);
      }

      for (const sub of subscribers) {
        try {
          // 1. Selfie + matn
          if (photoBuffer) {
            await this.bot.telegram.sendPhoto(
              sub.chatId,
              { source: photoBuffer, filename: 'selfie.jpg' },
              { caption, parse_mode: 'HTML' },
            );
          } else {
            await this.bot.telegram.sendMessage(sub.chatId, caption, {
              parse_mode: 'HTML',
            });
          }

          // 2. Yandex Maps static xarita rasmi
          if (mapBuffer) {
            await this.bot.telegram.sendPhoto(
              sub.chatId,
              { source: mapBuffer, filename: 'location.jpg' },
              {
                caption: bt('b.115', {
                  v1: isCheckIn ? bt('n.arrive') : bt('n.depart'),
                }),
                parse_mode: 'HTML',
              },
            );
          } else if (lat && lng) {
            // Static map yuklab bo'lmasa — Telegram native location
            await this.bot.telegram.sendLocation(sub.chatId, lat, lng);
          }
        } catch (e) {
          this.logger.warn(
            `notifyMobileCheckin failed to ${sub.chatId}: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    });
  }

  // ──────────────────────────────────────────
  // BROADCAST
  // ──────────────────────────────────────────
  async broadcast(message: BotMsg) {
    if (!this.bot) return;
    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: { ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION, isActive: true },
    });
    await this.perLocale(subscribers, async (subscribers) => {
      for (const sub of subscribers) {
        try {
          await this.bot.telegram.sendMessage(sub.chatId, renderMsg(message), {
            parse_mode: 'HTML',
          });
        } catch {
          this.logger.warn(`Broadcast failed to ${sub.chatId}`);
        }
      }
    });
  }

  /**
   * Hisob-varaq PDF'ini muassasa rahbarlariga (DIRECTOR/ADMIN obunalari) yuboradi.
   * Blok filtrini chetlab o'tadi: to'lanmagani uchun bloklangan muassasa ham
   * hisobni olishi kerak — aks holda to'lab blokdan chiqa olmaydi.
   * Qaytaradi: nechta chatga yetib bordi.
   */
  async sendBillingDocument(
    hospitalId: string,
    pdf: Buffer,
    filename: string,
    captionHtml: BotMsg,
  ): Promise<number> {
    if (!this.bot) return 0;
    const send =
      this.rawCallApi ?? this.bot.telegram.callApi.bind(this.bot.telegram);
    const subs = await this.prisma.telegramSubscription.findMany({
      where: {
        hospitalId,
        isActive: true,
        role: { in: ['DIRECTOR', 'ADMIN'] },
      },
      select: { chatId: true },
      distinct: ['chatId'],
    });
    let delivered = 0;
    for (const { chatId } of subs) {
      try {
        await send('sendDocument', {
          chat_id: chatId,
          document: { source: pdf, filename },
          caption: await this.inChat(chatId, () => renderMsg(captionHtml)),
          parse_mode: 'HTML',
        } as any);
        delivered++;
      } catch (e: any) {
        this.logger.warn(
          `Hisob-varaq yuborilmadi chat=${chatId}: ${e?.message ?? e}`,
        );
      }
    }
    return delivered;
  }

  async sendToChat(chatId: string, message: BotMsg) {
    if (!this.bot) return;
    const text = await this.inChat(chatId, () => renderMsg(message));
    await this.bot.telegram.sendMessage(chatId, text, {
      parse_mode: 'HTML',
    });
  }

  async broadcastToHospital(hospitalId: string, message: BotMsg) {
    if (!this.bot) return;
    // Faqat shu shifoxonaga ulangan chatlar — ulanmagan (hospitalId=null)
    // chatlarga shifoxona ma'lumoti yuborilmaydi.
    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId,
      },
    });
    await this.perLocale(subscribers, async (subscribers) => {
      for (const sub of subscribers) {
        try {
          await this.bot.telegram.sendMessage(sub.chatId, renderMsg(message), {
            parse_mode: 'HTML',
          });
        } catch {
          this.logger.warn(`broadcastToHospital failed to ${sub.chatId}`);
        }
      }
    });
  }

  // ──────────────────────────────────────────
  // HELPERS — report builders
  // ──────────────────────────────────────────

  /**
   * Bugungi davomat xulosasi + "Kelganlar / Kelmaganlar" tugmalari
   */
  private async buildTodaySummary(hospitalId: string): Promise<{
    text: string;
    keyboard: ReturnType<typeof Markup.inlineKeyboard>;
  }> {
    const todayStart = this.todayStart();
    const dateLabel = todayDateStr();
    const timeLabel = nowStr();

    const empWhere: any = { firedAt: null };
    empWhere.hospitalId = hospitalId;

    // Rejalashtirilgan bugun (schedule bo'lsa)
    const schedWhere: any = { date: todayStart, status: 'WORKING' };
    schedWhere.employee = { hospitalId };
    const scheduled = await this.prisma.schedule.findMany({
      where: schedWhere,
      select: { employeeId: true },
    });

    // Check-in qilganlar (bugun)
    const attWhere: any = { workDate: todayStart, checkIn: { not: null } };
    attWhere.employee = { hospitalId };
    const attendances = await this.prisma.attendanceRecord.findMany({
      where: attWhere,
      select: {
        employeeId: true,
        lateMinutes: true,
        excusedLateMin: true,
      },
    });

    let totalScheduled: number;
    let cameCount: number;
    let lateCount: number;
    let notCameCount: number;

    if (scheduled.length > 0) {
      // Schedule bor — faqat jadvalda bo'lganlarni hisoblash
      const scheduledIds = new Set(scheduled.map((s) => s.employeeId));
      const cameInSchedule = attendances.filter((a) =>
        scheduledIds.has(a.employeeId),
      );
      totalScheduled = scheduled.length;
      cameCount = cameInSchedule.length;
      lateCount = cameInSchedule.filter((a) => unexcusedLate(a) > 0).length;
      notCameCount = totalScheduled - cameCount;
    } else {
      // Schedule yo'q — barcha xodimlar va attendanceRecord dan hisoblash
      totalScheduled = await this.prisma.employee.count({ where: empWhere });
      cameCount = attendances.length;
      lateCount = attendances.filter((a) => unexcusedLate(a) > 0).length;
      notCameCount = totalScheduled - cameCount;
    }

    const text =
      bt('b.116') +
      bt('b.117', { dateLabel, timeLabel }) +
      bt('b.118', { totalScheduled }) +
      bt('b.119', { cameCount }) +
      bt('b.120', { v1: Math.max(0, notCameCount) }) +
      bt('b.121', { lateCount });

    return { text, keyboard: todayDetailKeyboard() };
  }

  /**
   * Bugun kelganlar ro'yhati (ism + kelgan vaqt)
   */
  private async buildCameList(hospitalId: string): Promise<string> {
    const todayStart = this.todayStart();
    const dateLabel = todayDateStr();

    const attWhere: any = { workDate: todayStart, checkIn: { not: null } };
    attWhere.employee = { hospitalId };

    const records = await this.prisma.attendanceRecord.findMany({
      where: attWhere,
      include: { employee: { include: { department: true } } },
      orderBy: { checkIn: 'asc' },
    });

    // Schedule bo'lsa, faqat jadvalda bo'lganlarni ko'rsatish
    const schedWhere: any = { date: todayStart, status: 'WORKING' };
    schedWhere.employee = { hospitalId };
    const scheduled = await this.prisma.schedule.findMany({
      where: schedWhere,
      select: { employeeId: true },
    });

    const came =
      scheduled.length > 0
        ? records.filter((r) =>
            new Set(scheduled.map((s) => s.employeeId)).has(r.employeeId),
          )
        : records;

    if (!came.length) {
      return bt('b.122', { dateLabel });
    }

    const list = came
      .slice(0, MAX_LIST)
      .map((r, i) => {
        const time = new Date(r.checkIn!).toLocaleTimeString('uz-UZ', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: TZ,
        });
        const lateMinutes = unexcusedLate(r);
        const late = lateMinutes > 0 ? bt('b.123', { lateMinutes }) : '';
        return `${i + 1}. <b>${r.employee.fullName}</b> — ${time}${late}`;
      })
      .join('\n');

    const tail =
      came.length > MAX_LIST
        ? `\n\n<i>...va yana ${came.length - MAX_LIST} ta</i>`
        : '';

    return bt('b.124', { dateLabel, length: came.length, list, tail });
  }

  /**
   * Bugun rejalashtirilgan, lekin hali check-in qilmaganlar
   */
  private async buildNotCheckedInList(hospitalId: string): Promise<string> {
    const todayStart = this.todayStart();
    const dateLabel = todayDateStr();
    const timeLabel = nowStr();

    const schedWhere: any = { date: todayStart, status: 'WORKING' };
    schedWhere.employee = { hospitalId };

    const schedules = await this.prisma.schedule.findMany({
      where: schedWhere,
      include: { employee: { include: { department: true } } },
    });

    if (!schedules.length) {
      return bt('b.125', { dateLabel });
    }

    const attWhere: any = { workDate: todayStart, checkIn: { not: null } };
    attWhere.employee = { hospitalId };

    const checkedIn = await this.prisma.attendanceRecord.findMany({
      where: attWhere,
      select: { employeeId: true },
    });
    const checkedInIds = new Set(checkedIn.map((r) => r.employeeId));

    const notYet = schedules.filter((s) => !checkedInIds.has(s.employeeId));

    if (!notYet.length) {
      return bt('b.126', { dateLabel, length: schedules.length });
    }

    const list = notYet
      .slice(0, MAX_LIST)
      .map(
        (s, i) =>
          `${i + 1}. <b>${s.employee.fullName}</b> — ${s.employee.department?.name || '—'} ❌`,
      )
      .join('\n');

    const tail =
      notYet.length > MAX_LIST
        ? `\n\n<i>...va yana ${notYet.length - MAX_LIST} ta</i>`
        : '';

    return (
      bt('b.127', { dateLabel }) +
      bt('b.128', { timeLabel }) +
      `${list}${tail}\n\n` +
      bt('b.129', { length: notYet.length, length1: schedules.length })
    );
  }

  /**
   * Haftalik hisobot attendance faktlaridan hisoblanadi. Cached weekly stat
   * tasdiqlangan izohdan oldin yozilgan bo'lishi mumkin, shuning uchun
   * kechikishni undan olish payroll bilan zid natija berardi.
   */
  private async buildWeeklyReport(hospitalId: string): Promise<string> {
    const weekStart = this.weekStart();

    const rawWhere: any = {
      workDate: { gte: weekStart },
      OR: [
        { lateMinutes: { gt: 0 } },
        { earlyLeaveMin: { gt: 0 } },
        { status: 'ABSENT' },
      ],
    };
    rawWhere.employee = { hospitalId };

    const raw = await this.prisma.attendanceRecord.findMany({
      where: rawWhere,
      include: { employee: { include: { department: true } } },
      orderBy: { workDate: 'asc' },
    });

    if (!raw.length) {
      return bt('b.130');
    }

    // Hodim bo'yicha guruhlash
    const empMap = new Map<
      string,
      {
        name: string;
        dept: string;
        lateMin: number;
        earlyMin: number;
        absent: number;
      }
    >();
    for (const r of raw) {
      if (!empMap.has(r.employeeId)) {
        empMap.set(r.employeeId, {
          name: r.employee.fullName,
          dept: r.employee.department?.name || '—',
          lateMin: 0,
          earlyMin: 0,
          absent: 0,
        });
      }
      const s = empMap.get(r.employeeId)!;
      s.lateMin += unexcusedLate(r);
      s.earlyMin += r.earlyLeaveMin;
      if (r.status === 'ABSENT') s.absent++;
    }

    const sorted = [...empMap.values()]
      .filter(
        (stats) => stats.lateMin > 0 || stats.earlyMin > 0 || stats.absent > 0,
      )
      .sort((a, b) => b.lateMin - a.lateMin)
      .slice(0, 20);
    if (!sorted.length) {
      return bt('b.130');
    }
    const weekLabel = weekStart.toLocaleDateString('uz-UZ', {
      day: '2-digit',
      month: '2-digit',
      timeZone: TZ,
    });

    const list = sorted
      .map((s, i) => {
        const parts: string[] = [];
        if (s.lateMin > 0) parts.push(bt('b.131', { lateMin: s.lateMin }));
        if (s.earlyMin > 0) parts.push(bt('b.132', { earlyMin: s.earlyMin }));
        if (s.absent > 0) parts.push(bt('b.133', { absent: s.absent }));
        return `${i + 1}. <b>${s.name}</b> (${s.dept})\n   ${parts.join(' | ')}`;
      })
      .join('\n\n');

    return bt('b.134', { weekLabel, list });
  }

  private async buildMonthlyReport(
    month: number,
    year: number,
    hospitalId: string,
  ): Promise<string> {
    const where: any = { month, year };
    where.employee = { hospitalId };

    const payrolls = await this.prisma.payrollRecord.findMany({
      where,
      include: { employee: { include: { department: true } } },
      orderBy: { netSalary: 'desc' },
      take: 30,
    });

    if (!payrolls.length) return bt('b.135', { month, year });

    const totalNet = payrolls.reduce((s, p) => s + Number(p.netSalary), 0);
    const totalDeductions = payrolls.reduce(
      (s, p) =>
        s +
        Number(p.lateDeduction) +
        Number(p.absenceDeduction) +
        Number(p.earlyLeaveDeduction),
      0,
    );

    return (
      bt('b.136', { month, year }) +
      bt('b.137', { length: payrolls.length }) +
      bt('b.138', { v1: Math.round(totalNet).toLocaleString() }) +
      bt('b.139', { v1: Math.round(totalDeductions).toLocaleString() }) +
      `<i>Batafsil ma'lumot uchun tizimga kiring</i>`
    );
  }

  // ── date utils (Asia/Tashkent = UTC+5) ──────────────────────────────────────

  /** Bugungi kun boshlang'ich vaqti — Toshkent vaqti bo'yicha (UTC+5) */
  private todayStart(): Date {
    const TZ_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC+5
    const now = new Date();
    // Toshkent vaqtiga o'tkazamiz
    const tashkent = new Date(now.getTime() + TZ_OFFSET_MS);
    // Kun boshiga (UTC da 00:00 Toshkent = UTC-5 oldingi kuni)
    tashkent.setUTCHours(0, 0, 0, 0);
    // UTC ga qaytaramiz
    return new Date(tashkent.getTime() - TZ_OFFSET_MS);
  }

  /** Haftaning dushanba kunidan boshlanish vaqti — Toshkent vaqti bo'yicha */
  private weekStart(): Date {
    const TZ_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC+5
    const now = new Date();
    const tashkent = new Date(now.getTime() + TZ_OFFSET_MS);
    tashkent.setUTCHours(0, 0, 0, 0);

    // 0=Yakshanba, 1=Dushanba ... 6=Shanba
    const day = tashkent.getUTCDay();
    // Dushanbaga qaytish: Yakshanba uchun -6, qolganlar uchun -(day-1)
    const daysBack = day === 0 ? 6 : day - 1;
    tashkent.setUTCDate(tashkent.getUTCDate() - daysBack);

    return new Date(tashkent.getTime() - TZ_OFFSET_MS);
  }

  // ──────────────────────────────────────────
  // NOTIFY: xodim ish vaqtida geofence tashqarisiga chiqdi
  // ──────────────────────────────────────────

  /**
   * Xodim ish vaqtida (check-in qilgan, check-out qilmagan) ruxsat etilgan
   * hududdan tashqariga chiqsa — directorga darhol xabar (statik xarita bilan).
   * Chaqiruvchi (`PushService.notifyGeofenceViolation`) allaqachon cooldown
   * (20 daqiqa) tekshirgan — bu yerda faqat yuborish mantig'i.
   */
  async notifyGeofenceAlert(
    employee: any,
    distanceMeters: number,
    lat: number,
    lng: number,
  ): Promise<void> {
    if (!this.bot) return;

    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId: employee.hospitalId,
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      const dist =
        distanceMeters < 1000
          ? `${Math.round(distanceMeters)} m`
          : `${(distanceMeters / 1000).toFixed(1)} km`;

      const timeStr = new Date().toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: TZ,
      });

      const caption =
        bt('b.140', { fullName: employee.fullName }) +
        bt('b.141', { dist }) +
        bt('b.104', { timeStr }) +
        bt('b.106', { v1: employee.department?.name || '—' }) +
        bt('b.142', { v1: employee.position?.name || '—' }) +
        bt('b.143', { v1: yandexMapLink(lat, lng) });

      const mapUrl = yandexStaticMapUrl(lat, lng, 'rd');

      await Promise.allSettled(
        subscribers.map(async (sub) => {
          try {
            await this.bot.telegram.sendPhoto(sub.chatId, mapUrl, {
              caption,
              parse_mode: 'HTML',
            });
          } catch {
            // Statik xarita yuklanmasa — hech bo'lmasa matnli xabar boradi
            try {
              await this.bot.telegram.sendMessage(sub.chatId, caption, {
                parse_mode: 'HTML',
              });
            } catch (e2) {
              this.logger.warn(
                `Geofence alert failed for ${sub.chatId}: ${e2 instanceof Error ? e2.message : String(e2)}`,
              );
            }
          }
        }),
      );
    });
  }

  /** Soxta joylashuv (Fake GPS) — muassasa Telegram obunachilariga matnli xabar */
  async notifyMockLocation(
    employee: {
      fullName?: string | null;
      hospitalId: string;
      department?: { name?: string | null } | null;
      position?: { name?: string | null } | null;
    },
    context: 'CHECK_IN' | 'CHECK_OUT' | 'TRACKING',
  ): Promise<void> {
    if (!this.bot) return;
    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId: employee.hospitalId,
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      const esc = (v: string) =>
        v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const timeStr = new Date().toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: TZ,
      });
      const where =
        context === 'CHECK_IN'
          ? bt('b.144')
          : context === 'CHECK_OUT'
            ? bt('b.145')
            : bt('b.146');
      const text =
        bt('b.147', { v1: esc(employee.fullName || 'Xodim') }) +
        bt('b.148', { where }) +
        bt('b.104', { timeStr }) +
        bt('b.106', { v1: esc(employee.department?.name || '—') }) +
        bt('b.107', { v1: esc(employee.position?.name || '—') });

      await Promise.allSettled(
        subscribers.map((sub) =>
          this.bot.telegram
            .sendMessage(sub.chatId, text, { parse_mode: 'HTML' })
            .catch((e) =>
              this.logger.warn(
                `Mock-location alert failed for ${sub.chatId}: ${e instanceof Error ? e.message : String(e)}`,
              ),
            ),
        ),
      );
    });
  }

  // ──────────────────────────────────────────
  // NOTIFY: oylik to'lov qarzdorligi eslatmasi (FAZA 5, 2-bosqich, 2026-09-19)
  // ──────────────────────────────────────────

  /**
   * Shifoxona qarzdor bo'lsa (consecutiveUnpaidMonths > 0) — direktorga
   * oyiga bir marta Telegram orqali eslatma. Takroriy yuborilmasligini
   * chaqiruvchi (`CronService.paymentReminderCron`) `Hospital.lastPaymentReminderPeriod`
   * orqali nazorat qiladi — bu metod faqat yuborish mantig'i.
   */
  async notifyPaymentReminder(
    hospital: { id: string; name: string },
    debtInfo: { consecutiveUnpaidMonths: number; totalDebt: number },
  ): Promise<void> {
    if (!this.bot) return;

    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId: hospital.id,
        role: 'DIRECTOR',
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      const debtStr = debtInfo.totalDebt.toLocaleString('uz-UZ') + bt('b.149');

      const message =
        bt('b.150') +
        bt('b.151', { name: hospital.name }) +
        bt('b.152', { v1: debtInfo.consecutiveUnpaidMonths }) +
        bt('b.153', { debtStr }) +
        bt('b.154');

      await Promise.allSettled(
        subscribers.map(async (sub) => {
          try {
            await this.bot.telegram.sendMessage(
              sub.chatId,
              renderMsg(message),
              {
                parse_mode: 'HTML',
              },
            );
          } catch (e) {
            this.logger.warn(
              `Payment reminder failed for ${sub.chatId}: ${e instanceof Error ? e.message : String(e)}`,
            );
          }
        }),
      );
    });
  }

  // ──────────────────────────────────────────
  // LEAVE REQUEST NOTIFICATIONS
  // ──────────────────────────────────────────

  /**
   * Ta'til so'rovi yaratilganda / tasdiqlanganida / rad etilganda xabar yuborish
   * @param leave  — LeaveRequest with employee.hospital, employee.department
   * @param action — 'CREATED' | 'APPROVED' | 'REJECTED'
   */
  async notifyLeaveRequest(
    leave: any,
    action: 'CREATED' | 'APPROVED' | 'REJECTED' | 'REVOKED',
  ): Promise<void> {
    if (!this.bot) return;

    const employee = leave.employee;
    const startStr = new Date(leave.startDate).toLocaleDateString('uz-UZ', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: TZ,
    });
    const endStr = new Date(leave.endDate).toLocaleDateString('uz-UZ', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: TZ,
    });

    const typeLabelOf = (): string =>
      (
        ({
          VACATION: bt('b.155'),
          SICK: bt('b.156'),
          PERSONAL: bt('b.157'),
          MATERNITY: bt('b.158'),
          UNPAID: bt('b.159'),
        }) as Record<string, string>
      )[leave.type] ?? leave.type;

    if (action === 'CREATED') {
      // Direktorga xabar — PENDING so'rov keldi
      const subscribers = await this.prisma.telegramSubscription.findMany({
        where: {
          ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
          isActive: true,
          hospitalId: leave.hospitalId,
        },
      });
      if (!subscribers.length) return;

      await this.perLocale(subscribers, async (subscribers) => {
        const typeLabel = typeLabelOf();
        const emoji =
          leave.type === 'SICK'
            ? '🤒'
            : leave.type === 'MATERNITY'
              ? '🤱'
              : '🏖';
        const message =
          bt('n.leaveReq', { emoji }) +
          bt('b.160', { v1: employee?.fullName || '—' }) +
          bt('b.106', { v1: employee?.department?.name || '—' }) +
          bt('b.161', { typeLabel }) +
          bt('b.162', { startStr, endStr, daysCount: leave.daysCount }) +
          (leave.reason ? bt('b.163', { reason: leave.reason }) : '') +
          bt('b.164');

        for (const sub of subscribers) {
          try {
            await this.bot.telegram.sendMessage(
              sub.chatId,
              renderMsg(message),
              {
                parse_mode: 'HTML',
              },
            );
          } catch (e) {
            this.logger.warn(
              `Leave notify failed to ${sub.chatId}: ${e instanceof Error ? e.message : String(e)}`,
            );
          }
        }
      });
    } else {
      // Xodimga shaxsiy xabar — agar telegramChatId bo'lsa
      if (!employee?.telegramChatId) return;

      const isApproved = action === 'APPROVED';
      const isRevoked = action === 'REVOKED';
      const emoji = isApproved ? '✅' : isRevoked ? '⚠️' : '❌';
      const message = await this.inChat(
        employee.telegramChatId,
        () =>
          bt('n.leaveDecided', {
            emoji,
            status: bt(
              isApproved ? 'n.approved' : isRevoked ? 'n.revoked' : 'b.165',
            ),
          }) +
          bt('b.161', { typeLabel: typeLabelOf() }) +
          bt('b.162', { startStr, endStr, daysCount: leave.daysCount }) +
          (leave.reviewNote
            ? bt('b.166', { reviewNote: leave.reviewNote })
            : ''),
      );

      try {
        await this.bot.telegram.sendMessage(employee.telegramChatId, message, {
          parse_mode: 'HTML',
        });
      } catch (e) {
        this.logger.warn(
          `Leave decision notify to employee failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }

  async handleUpdate(update: any): Promise<void> {
    if (!this.bot) return;
    await this.bot.handleUpdate(update);
  }

  async notifyTerminalConnectivity(
    hospitalId: string,
    hospitalName: string,
    terminalName: string,
    isOnline: boolean,
  ) {
    if (!this.bot) return;

    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId,
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      const escapeHtml = (value: string) =>
        value
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const message = isOnline
        ? bt('b.167', {
            v1: escapeHtml(hospitalName),
            v2: escapeHtml(terminalName),
          })
        : bt('b.168', {
            v1: escapeHtml(hospitalName),
            v2: escapeHtml(terminalName),
          });

      await Promise.allSettled(
        subscribers.map((sub) =>
          this.bot!.telegram.sendMessage(sub.chatId, renderMsg(message), {
            parse_mode: 'HTML',
          }),
        ),
      );
    });
  }

  async notifyMissedCheckout(
    hospitalId: string,
    employeeName: string,
    expectedCheckOut: Date,
  ) {
    if (!this.bot) return;

    const subscribers = await this.prisma.telegramSubscription.findMany({
      where: {
        ...NOT_BLOCKED_HOSPITAL_SUBSCRIPTION,
        isActive: true,
        hospitalId,
        role: 'DIRECTOR',
      },
    });
    if (!subscribers.length) return;
    await this.perLocale(subscribers, async (subscribers) => {
      const escapeHtml = (value: string) =>
        value
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const time = expectedCheckOut.toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: TZ,
      });
      const message =
        bt('b.169') +
        bt('b.170', { v1: escapeHtml(employeeName) }) +
        bt('b.171', { time });

      await Promise.allSettled(
        subscribers.map((sub) =>
          this.bot!.telegram.sendMessage(sub.chatId, renderMsg(message), {
            parse_mode: 'HTML',
          }),
        ),
      );
    });
  }
}
