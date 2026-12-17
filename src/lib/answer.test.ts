import { describe, expect, it } from 'vitest';
import { checkGerman, checkJapanese, editDistance, longVowelKey, normalizeGerman, searchKey } from './answer';
import { pickDistractors } from './choices';
import { analyzeTable, rowsToDrafts } from './tableImport';
import { readFileSync } from 'node:fs';
import { toRomaji } from 'wanakana';
import type { Word } from '../types';

describe('normalizeGerman', () => {
  it.each([
    ['Der Lehrer', 'lehrer'],
    ['  sich freuen ', 'freuen'],
    ['Universität', 'universitaet'],
    ['(mit dem Zug) fahren', 'fahren'],
    ['Straße!', 'strasse'],
    ['to eat', 'eat'],
  ])('%s → %s', (input, out) => {
    expect(normalizeGerman(input)).toBe(out);
  });
});

describe('checkGerman (JP→DE)', () => {
  const meanings = ['Lehrer', 'Lehrerin'];
  it('Groß-/Kleinschreibung und Artikel egal', () => {
    expect(checkGerman('der lehrer', meanings)).toBe('correct');
    expect(checkGerman('LEHRERIN', meanings)).toBe('correct');
  });
  it('eine von mehreren Bedeutungen genügt, auch mit Komma eingegeben', () => {
    expect(checkGerman('gehen', ['gehen', 'fahren'])).toBe('correct');
    expect(checkGerman('laufen, fahren', ['gehen', 'fahren'])).toBe('correct');
  });
  it('Klammern in der Bedeutung sind optional', () => {
    expect(checkGerman('fahren', ['(mit dem Zug) fahren'])).toBe('correct');
  });
  it('Umlaute dürfen umschrieben werden', () => {
    expect(checkGerman('Universitaet', ['Universität'])).toBe('correct');
  });
  it('ein Tippfehler bei längeren Wörtern → typo', () => {
    expect(checkGerman('Lehrr', meanings)).toBe('typo');
    expect(checkGerman('Bibliotehk', ['Bibliothek'])).toBe('typo'); // Buchstabendreher
    expect(checkGerman('Bibliotek', ['Bibliothek'])).toBe('typo');
    expect(checkGerman('Biblotek', ['Bibliothek'])).toBe('wrong'); // zwei Fehler
  });
  it('kurze Wörter müssen exakt stimmen', () => {
    expect(checkGerman('Bich', ['Buch'])).toBe('wrong');
  });
  it('leer oder falsch → wrong', () => {
    expect(checkGerman('', meanings)).toBe('wrong');
    expect(checkGerman('Schüler', meanings)).toBe('wrong');
  });
});

describe('checkJapanese (DE→JP)', () => {
  const taberu = { kana: 'たべる', kanji: '食べる' };
  it('Romaji, Kana und Kanji werden akzeptiert', () => {
    expect(checkJapanese('taberu', taberu)).toBe('correct');
    expect(checkJapanese('たべる', taberu)).toBe('correct');
    expect(checkJapanese('食べる', taberu)).toBe('correct');
    expect(checkJapanese(' TABERU ', taberu)).toBe('correct');
  });
  it('Katakana-Wörter auch mit Hiragana/Romaji', () => {
    const coffee = { kana: 'コーヒー' };
    expect(checkJapanese('ko-hi-', coffee)).toBe('correct');
    expect(checkJapanese('こーひー', coffee)).toBe('correct');
    expect(checkJapanese('コーヒー', coffee)).toBe('correct');
  });
  it('ん am Ende', () => {
    expect(checkJapanese('hon', { kana: 'ほん', kanji: '本' })).toBe('correct');
    expect(checkJapanese('shinbun', { kana: 'しんぶん' })).toBe('correct');
  });
  it('falsch', () => {
    expect(checkJapanese('nomu', taberu)).toBe('wrong');
    expect(checkJapanese('', taberu)).toBe('wrong');
  });
});

describe('checkJapanese – lange Vokale in anderer Schreibweise', () => {
  const ok = (input: string, kana: string) => expect(checkJapanese(input, { kana }), `${input} → ${kana}`).not.toBe('wrong');

  it('Tipp-Romaji bleibt „correct“ (nicht nur „variant“)', () => {
    expect(checkJapanese('ohayou', { kana: 'おはよう' })).toBe('correct');
    expect(checkJapanese('sensei', { kana: 'せんせい' })).toBe('correct');
    expect(checkJapanese('おはよう', { kana: 'おはよう' })).toBe('correct');
  });

  it('Genki-Schreibweise (doppelte Vokale) → variant', () => {
    expect(checkJapanese('ohayoo', { kana: 'おはよう' })).toBe('variant');
    expect(checkJapanese('sensee', { kana: 'せんせい' })).toBe('variant');
    expect(checkJapanese('gakusee', { kana: 'がくせい' })).toBe('variant');
    expect(checkJapanese('tookyoo', { kana: 'とうきょう' })).toBe('variant');
    expect(checkJapanese('kyoo', { kana: 'きょう' })).toBe('variant');
    expect(checkJapanese('eego', { kana: 'えいご' })).toBe('variant');
  });

  it('Hepburn mit Makron → variant', () => {
    expect(checkJapanese('ohayō', { kana: 'おはよう' })).toBe('variant');
    expect(checkJapanese('Tōkyō', { kana: 'とうきょう' })).toBe('variant');
    expect(checkJapanese('sūgaku', { kana: 'すうがく' })).toBe('variant');
  });

  it('Katakana-Langvokale: Strich, doppelter Vokal, ou/ei', () => {
    ok('ko-hi-', 'コーヒー');
    ok('koohii', 'コーヒー');
    ok('kouhii', 'コーヒー');
    ok('seetaa', 'セーター');
    ok('biiru', 'ビール');
    ok('kaado', 'カード');
    ok('suupaa', 'スーパー');
    ok('keeki', 'ケーキ');
    ok('kēki', 'ケーキ');
  });

  it('auch wenn das Wort selbst mit doppeltem Vokal gespeichert ist', () => {
    ok('ookii', 'おおきい');
    ok('oneesan', 'おねえさん');
    ok('oniisan', 'おにいさん');
    ok('ojiisan', 'おじいさん');
    expect(checkJapanese('toori', { kana: 'とおり' })).toBe('correct');
  });

  // Die wichtigste Eigenschaft: kurz und lang bleiben verschieden.
  it.each([
    ['obasan', 'おばあさん'], // Tante ≠ Großmutter
    ['obaasan', 'おばさん'],
    ['ojisan', 'おじいさん'], // Onkel ≠ Großvater
    ['ojiisan', 'おじさん'],
    ['yuki', 'ゆうき'], // Schnee ≠ Mut
    ['yuuki', 'ゆき'],
    ['koko', 'こうこう'], // hier ≠ Oberschule
    ['kookoo', 'ここ'],
    ['ie', 'いいえ'], // Haus ≠ nein
    ['iie', 'いえ'],
    ['ohayo', 'おはよう'],
    ['sense', 'せんせい'],
    ['biru', 'ビール'], // Gebäude ≠ Bier
    ['kado', 'カード'],
    ['heya', 'へいや'],
    ['shujin', 'しゅうじん'],
    ['iu', 'いい'], // u ist kein langes i
    ['ii', 'いう'],
    ['eigo', 'えいがく'],
    ['ooki', 'おおきい'],
  ])('„%s“ ist NICHT %s', (input, kana) => {
    expect(checkJapanese(input, { kana })).toBe('wrong');
  });

  it('o+u bzw. e+i nur in dieser Reihenfolge (u+o, i+e sind keine Langvokale)', () => {
    expect(checkJapanese('kuo', { kana: 'くう' })).toBe('wrong');
    expect(checkJapanese('kie', { kana: 'きい' })).toBe('wrong');
  });

  it('bekannte Grenze: echte おう/おお-Wortpaare gelten als gleich (mit Hinweis auf Kana)', () => {
    // こおり (Eis) / こうり (Einzelhandel) – sehr selten, daher bewusst akzeptiert
    expect(checkJapanese('koori', { kana: 'こうり' })).toBe('variant');
  });

  it('eigene Romaji-Schreibweise des Wortes zählt als exakt richtig', () => {
    expect(checkJapanese('koohii', { kana: 'コーヒー' })).toBe('correct');
    expect(checkJapanese('ohayoo', { kana: 'おはよう', romaji: 'ohayoo' })).toBe('correct');
  });

  it('Kanji-Antwort bleibt exakt', () => {
    expect(checkJapanese('食べる', { kana: 'たべる', kanji: '食べる' })).toBe('correct');
    expect(checkJapanese('食る', { kana: 'たべる', kanji: '食べる' })).toBe('wrong');
  });
});

describe('checkJapanese – Kreuztest aller Beispielwörter', () => {
  it('kein Wort zählt als richtige Antwort für ein anderes', () => {
    const files = ['examples/beispiel-vokabeln.csv', 'examples/test-20-woerter.txt'];
    const words = files.flatMap((f) => {
      const a = analyzeTable(readFileSync(f, 'utf-8'));
      return rowsToDrafts(a.rows, a.mapping, a.hasHeader).flatMap((r) => (r.draft ? [r.draft] : []));
    });
    // zusätzlich typische Genki-Wörter mit langen Vokalen
    const extra = ['おはよう', 'ありがとう', 'こうこう', 'ここ', 'おばあさん', 'おばさん', 'ゆうき', 'ゆき', 'きょう', 'きよう', 'えいが', 'えいご', 'とけい', 'とけ', 'ビール', 'ビル', 'コーヒー', 'こひ'];
    const kanaList = [...new Set([...words.map((w) => w.kana), ...extra])];
    expect(kanaList.length).toBeGreaterThan(40);
    for (const a of kanaList) {
      for (const b of kanaList) {
        if (a === b) continue;
        for (const input of [a, toRomaji(a)]) {
          expect(checkJapanese(input, { kana: b }), `„${input}“ gegen ${b}`).toBe('wrong');
        }
      }
      // und jedes Wort ist für sich selbst richtig
      expect(checkJapanese(toRomaji(a), { kana: a }), a).toBe('correct');
    }
  });
});

describe('editDistance', () => {
  it('zählt Änderungen', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('abcd', 'abdc')).toBe(1);
  });
});

describe('pickDistractors', () => {
  const w = (id: string, extra: Partial<Word>): Word => ({
    id,
    kana: id,
    meaning_de: [id],
    tags: [],
    active: true,
    created_at: 0,
    updated_at: 0,
    deleted: false,
    ...extra,
  });
  const target = w('taberu', { lesson: 3, part_of_speech: 'ru-Verb', meaning_de: ['essen'] });
  const pool = [
    target,
    w('nomu', { lesson: 3, part_of_speech: 'u-Verb' }),
    w('miru', { lesson: 3, part_of_speech: 'ru-Verb' }),
    w('hon', { lesson: 4, part_of_speech: 'Nomen' }),
    w('neru', { lesson: 5, part_of_speech: 'ru-Verb' }),
    w('kuu', { lesson: 3, meaning_de: ['Essen'] }), // gleiche Bedeutung → ausgeschlossen
  ];
  it('bevorzugt gleiche Lektion und Wortart, schließt gleiche Bedeutung aus', () => {
    const picks = pickDistractors(target, pool, 3).map((x) => x.id);
    expect(picks).toHaveLength(3);
    expect(picks[0]).toBe('miru'); // Lektion + Wortart
    expect(picks[1]).toBe('nomu'); // Lektion
    expect(picks).not.toContain('kuu');
    expect(picks).not.toContain('taberu');
  });
  it('liefert weniger, wenn der Pool klein ist', () => {
    expect(pickDistractors(target, [target, pool[1]], 3)).toHaveLength(1);
  });
});

describe('searchKey (Vokabelsuche)', () => {
  const hit = (q: string, kana: string) => longVowelKey(kana).includes(searchKey(q)) && searchKey(q) !== '';
  it('alle Schreibweisen langer Vokale finden dasselbe Wort', () => {
    for (const q of ['booshi', 'boushi', 'bōshi', 'ぼうし', 'ぼおし', 'BOUSHI']) expect(hit(q, 'ぼうし')).toBe(true);
    for (const q of ['ohayoo', 'ohayou', 'ohayō', 'ohayo']) expect(hit(q, 'おはよう')).toBe(true);
    expect(hit('koohii', 'コーヒー')).toBe(true);
    expect(hit('kouhii', 'コーヒー')).toBe(true);
  });
  it('kurz und lang bleiben verschieden, Teilsuche geht', () => {
    expect(hit('obaasan', 'おばさん')).toBe(false);
    expect(hit('yuuki', 'ゆき')).toBe(false);
    expect(hit('tabe', 'たべる')).toBe(true);
  });
  it('nicht japanisch lesbare Eingaben ergeben keinen Schlüssel', () => {
    expect(searchKey('Hut')).toBe('');
    expect(searchKey('')).toBe('');
  });
});
