import { describe, expect, it } from 'vitest';
import type { Token } from '../types';
import { newReadingCard, rateReview } from '../lib/fsrs';
import { compareTranslation, difficultyOf, knownKanjiSet, newToday, rankNewSentences, readingQueueParts, readStatus } from './readingQueue';

const NOW = new Date('2026-12-16T12:00:00').getTime();
const DAY = 86_400_000;

// Mini-Sätze: [Oberfläche, Grundform, Lesung, Inhaltswort]
const tok = (s: string, base = s, reading = '', c: 0 | 1 = 1): Token => [s, base, reading, c];
const P = (s: string): Token => tok(s, s, '', 0);

const known = new Set(['私', 'わたし', '学生', 'がくせい', '本', 'ほん', '読む', 'よむ', '猫', 'ねこ']);

// 1: 私は学生です（alles bekannt） 2: 私は本を読む（alles bekannt） 3: 猫が魚を食べる（2 unbekannt）
// 4: 私は先生です（1 unbekannt） 5: 犬が鳥と魚を見た（zu viele unbekannt） 6: 本（nur 1 Inhaltswort）
const S = [
  { id: 1, tokens: [tok('私', '私', 'わたし'), P('は'), tok('学生', '学生', 'がくせい'), P('です')] },
  { id: 2, tokens: [tok('私', '私', 'わたし'), P('は'), tok('本', '本', 'ほん'), P('を'), tok('読む', '読む', 'よむ')] },
  { id: 3, tokens: [tok('猫', '猫', 'ねこ'), P('が'), tok('魚', '魚', 'さかな'), P('を'), tok('食べる', '食べる', 'たべる')] },
  { id: 4, tokens: [tok('私', '私', 'わたし'), P('は'), tok('先生', '先生', 'せんせい'), P('です')] },
  { id: 5, tokens: [tok('犬'), P('が'), tok('鳥'), P('と'), tok('魚'), P('を'), tok('見た', '見る')] },
  { id: 6, tokens: [tok('本', '本', 'ほん')] },
];

describe('difficultyOf', () => {
  const kk = knownKanjiSet(known);
  it('zählt unbekannte Wörter und Kanji', () => {
    const d = difficultyOf(S[2].tokens, known, kk);
    expect(d.unknown).toBe(2);
    expect(d.length).toBe(3);
    expect(d.newKanji).toBe(2); // 魚, 食
  });
  it('kurz und bekannt = leicht, viele unbekannte = schwer', () => {
    expect(difficultyOf(S[0].tokens, known, kk).level).toBe('leicht');
    expect(difficultyOf(S[4].tokens, known, kk).level).toBe('schwer');
  });
  it('eigene Bewertung verschiebt die Stufe', () => {
    let c = newReadingCard('s', '1', 'jp_de', 0);
    c = { ...rateReview(c, 3, NOW - 60 * DAY), state: 2, stability: 40 };
    const easyBase = difficultyOf(S[2].tokens, known, kk).level; // mittel
    expect(easyBase).toBe('mittel');
    expect(difficultyOf(S[2].tokens, known, kk, c).level).toBe('leicht');
    const hard = { ...c, lapses: 3 };
    expect(difficultyOf(S[2].tokens, known, kk, hard).level).toBe('schwer');
  });
});

describe('rankNewSentences', () => {
  it('höchstens 2 unbekannte, mind. 2 Inhaltswörter; 1 unbekanntes Wort zuerst', () => {
    const r = rankNewSentences(S, known, new Set(), NOW).map((s) => s.id);
    expect(r[0]).toBe(4); // genau 1 neues Wort
    expect(r).not.toContain(5); // 4 unbekannte
    expect(r).not.toContain(6); // nur 1 Inhaltswort
    expect(new Set(r)).toEqual(new Set([1, 2, 3, 4]));
    expect(r.indexOf(3)).toBe(3); // 2 unbekannte zuletzt
  });
  it('bereits gelesene werden ausgelassen', () => {
    expect(rankNewSentences(S, known, new Set(['4', '1']), NOW).map((s) => s.id)).not.toContain(4);
  });
});

describe('readingQueueParts', () => {
  const base = { sentences: S, passageIds: new Set<string>(), known, newPerDay: 2, translate: true, now: NOW };

  it('Tagesziel für neue Sätze, Rest wartet', () => {
    const p = readingQueueParts({ ...base, cards: [] });
    expect(p.fresh).toHaveLength(2);
    expect(p.fresh.every((c) => c.direction === 'jp_de' && c.state === 0)).toBe(true);
    expect(p.heldBack).toBe(2);
    expect(readingQueueParts({ ...base, cards: [], extraNew: 5 }).fresh).toHaveLength(4);
  });

  it('heute schon gelesene zählen aufs Tagesziel; fällige kommen dazu', () => {
    const todayCard = rateReview(newReadingCard('s', '1', 'jp_de', 0), 4, NOW - 1000); // Leicht → erst in Tagen wieder
    const dueCard = { ...rateReview(newReadingCard('s', '2', 'jp_de', 0), 3, NOW - 10 * DAY), state: 2, due: NOW - DAY };
    expect(newToday([todayCard, dueCard], 'jp_de', NOW)).toBe(1);
    const p = readingQueueParts({ ...base, cards: [todayCard, dueCard] });
    expect(p.due.map((c) => c.ref)).toEqual(['2']);
    expect(p.fresh.filter((c) => c.direction === 'jp_de')).toHaveLength(1);
  });

  it('Übersetzen DE→JP erst, wenn der Satz beim Lesen sicher sitzt – und nur wenn eingeschaltet', () => {
    const learning = rateReview(newReadingCard('s', '1', 'jp_de', 0), 1, NOW - 1000); // noch Lernphase
    const graduated = { ...rateReview(newReadingCard('s', '2', 'jp_de', 0), 3, NOW - 5 * DAY), state: 2, due: NOW + 5 * DAY };
    const p = readingQueueParts({ ...base, cards: [learning, graduated] });
    expect(p.fresh.filter((c) => c.direction === 'de_jp').map((c) => c.ref)).toEqual(['2']);
    expect(readingQueueParts({ ...base, translate: false, cards: [learning, graduated] }).fresh.some((c) => c.direction === 'de_jp')).toBe(false);
  });

  it('Karten zu verschwundenen Sätzen/Texten werden ignoriert', () => {
    const gone = { ...rateReview(newReadingCard('s', '999', 'jp_de', 0), 3, NOW - 10 * DAY), state: 2, due: NOW - DAY };
    const text = { ...rateReview(newReadingCard('p', 'abc', 'jp_de', 0), 3, NOW - 10 * DAY), state: 2, due: NOW - DAY };
    expect(readingQueueParts({ ...base, cards: [gone, text] }).due).toEqual([]);
    expect(readingQueueParts({ ...base, passageIds: new Set(['abc']), cards: [gone, text] }).due.map((c) => c.ref)).toEqual(['abc']);
  });
});

describe('readStatus', () => {
  it('neu / lernt / sicher', () => {
    const c = newReadingCard('s', '1', 'jp_de', 0);
    expect(readStatus(undefined)).toBe('neu');
    expect(readStatus(c)).toBe('neu');
    expect(readStatus({ ...c, state: 1 })).toBe('lernt');
    expect(readStatus({ ...c, state: 2, stability: 30 })).toBe('sicher');
  });
});

describe('compareTranslation (DE→JP)', () => {
  const sol = [tok('私', '私', 'わたし'), P('は'), tok('本', '本', 'ほん'), P('を'), tok('読みました', '読む', 'よみました')];
  it('erkennt Kanji, Kana-Lesung und Verbstamm', () => {
    expect(compareTranslation('わたしはほんをよみました', sol)).toMatchObject({ found: 3, total: 3 });
    expect(compareTranslation('私は本を読む', sol)).toMatchObject({ found: 3, total: 3 });
    const r = compareTranslation('わたしは', sol);
    expect(r.found).toBe(1);
    expect(r.hits).toEqual([true, null, false, null, false]);
  });
  it('kurze Kana-Stämme zählen nicht als Treffer', () => {
    const ii = [tok('いい', 'いい', '')];
    expect(compareTranslation('いえ', ii).found).toBe(0);
  });
});
