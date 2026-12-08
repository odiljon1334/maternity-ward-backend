import { bt, renderMsg, withBotLocale } from './index';
import { botUz } from './bot.uz';
import { botRu } from './bot.ru';

describe('bot i18n', () => {
  it('matn chat tilida yasaladi', () => {
    const msg = () => bt('cr.23');
    expect(withBotLocale('uz', () => renderMsg(msg))).toBe('✅ Hamma yaxshi!');
    expect(withBotLocale('ru', () => renderMsg(msg))).toBe('✅ Всё хорошо!');
    expect(withBotLocale('uz-Cyrl', () => renderMsg(msg))).toBe(
      '✅ Ҳамма яхши!',
    );
  });

  it("ruscha tarjimada {o'rinlar} o'zbekcha bilan bir xil", () => {
    const ph = (s: string) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(botUz) as (keyof typeof botUz)[]) {
      expect([k, ph(botRu[k])]).toEqual([k, ph(botUz[k])]);
    }
  });
});
