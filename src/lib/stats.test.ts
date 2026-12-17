import { describe, expect, it } from 'vitest';
import { newReview, rateReview } from './fsrs';
import { activitySummary, addDays, forecast, heatmap, progressByStatus, ratingsPerDay, retention, weeklyProgress } from './stats';
import { dayKey } from './session';
import type { Review, Word } from '../types';

// Mittwoch, 16.12.2026, 12 Uhr
const NOW = new Date('2026-12-16T12:00:00').getTime();

function word(id: string, extra: Partial<Word> = {}): Word {
  return { id, kana: id, meaning_de: [id], tags: [], active: true, created_at: 0, updated_at: 0, deleted: false, ...extra };
}

/** Karte mit Bewertungen an den angegebenen Tagen (0 = heute, 1 = gestern …) */
function ratedOn(id: string, daysAgo: number[]): Review {
  const r = newReview(id, 'jp_de', 0);
  r.history = daysAgo.map((d) => ({ t: addDays(NOW, -d), r: 3, s: 2 }));
  return r;
}

describe('activitySummary', () => {
  it('Serie, längste Serie, Lerntage und ausgelassene Tage', () => {
    // gelernt: heute, gestern, vorgestern; Lücke; 5–9 Tage her (5 Tage am Stück)
    const perDay = ratingsPerDay([ratedOn('a', [0, 1, 2, 5, 6, 7, 8, 9]), ratedOn('b', [0])]);
    const a = activitySummary(perDay, NOW);
    expect(a.streak).toBe(3);
    expect(a.longest).toBe(5);
    expect(a.learnedDays).toBe(8);
    // ausgelassen nur zwischen erstem Lerntag (vor 9 Tagen) und gestern: Tag 3 und 4
    expect(a.missedDays).toBe(2);
    expect(a.today).toBe(2);
    expect(a.totalRatings).toBe(9);
  });
  it('heute noch nicht gelernt: Serie zählt bis gestern, heute ist kein Aussetzer', () => {
    const a = activitySummary(ratingsPerDay([ratedOn('a', [1, 2])]), NOW);
    expect(a.streak).toBe(2);
    expect(a.missedDays).toBe(0);
  });
  it('ohne Daten alles 0', () => {
    const a = activitySummary(new Map(), NOW);
    expect(a).toMatchObject({ streak: 0, longest: 0, learnedDays: 0, missedDays: 0 });
  });
});

describe('heatmap', () => {
  it('Wochen von Montag bis Sonntag, zukünftige Tage markiert', () => {
    const h = heatmap(ratingsPerDay([ratedOn('a', [0, 0, 7])]), NOW, 3);
    expect(h).toHaveLength(3);
    const thisWeek = h[2];
    expect(new Date(addDays(NOW, 0)).getDay()).toBe(3); // Mittwoch
    expect(thisWeek[0].key).toBe('2026-12-14'); // Montag
    expect(thisWeek[2]).toMatchObject({ key: dayKey(NOW), count: 2, future: false });
    expect(thisWeek[3].future).toBe(true);
    expect(h[1][2].count).toBe(1); // Mittwoch letzte Woche
  });
});

describe('progressByStatus', () => {
  it('zählt neu / lernt / sicher, nur aktive Wörter, je Lektion', () => {
    const words = [word('w1', { lesson: 1 }), word('w2', { lesson: 1 }), word('w3', { lesson: 2 }), word('w4', { active: false })];
    const sicher = (id: string) => ({ ...newReview(id, 'jp_de', 0), state: 2, stability: 40 });
    const lernt = (id: string) => ({ ...newReview(id, 'jp_de', 0), state: 1, stability: 1 });
    const reviews = [sicher('w1'), lernt('w2'), newReview('w3', 'jp_de', 0), sicher('w4')];
    const p = progressByStatus(words, reviews);
    expect(p.all).toEqual({ neu: 1, lernt: 1, sicher: 1, total: 3 });
    expect(p.byLesson.map((l) => [l.lesson, l.counts.total])).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });
});

describe('weeklyProgress', () => {
  it('neue Wörter zählen in der Woche ihrer ersten Bewertung (beide Richtungen = 1 Wort)', () => {
    const a1 = ratedOn('a', [0, 1]);
    const a2 = { ...ratedOn('a', [8]), id: 'a:de_jp', direction: 'de_jp' as const };
    const b = ratedOn('b', [1]);
    const w = weeklyProgress([a1, a2, b], NOW, 3);
    expect(w.map((x) => x.newWords)).toEqual([0, 1, 1]);
    expect(w.map((x) => x.ratings)).toEqual([0, 1, 3]);
  });
});

describe('retention', () => {
  it('nur Wiederholungen bereits gelernter Karten zählen', () => {
    const r = newReview('a', 'jp_de', 0);
    r.history = [
      { t: NOW - 1000, r: 1, s: 0 }, // erstes Lernen: zählt nicht
      { t: NOW - 900, r: 3, s: 2 },
      { t: NOW - 800, r: 1, s: 2 },
      { t: NOW - 700, r: 2, s: 2 },
      { t: NOW - 40 * 86_400_000, r: 1, s: 2 }, // zu alt
    ];
    expect(retention([r], NOW)).toEqual({ rate: 2 / 3, count: 3 });
    expect(retention([], NOW).rate).toBeNull();
  });
});

describe('forecast', () => {
  it('überfällige zählen für heute, spätere je Tag, neue gar nicht', () => {
    const words = [word('a'), word('b'), word('c'), word('d')];
    const learned = (id: string, due: number) => ({ ...rateReview(newReview(id, 'jp_de', 0), 3, NOW - 86_400_000), state: 2, due });
    const reviews = [learned('a', NOW - 1000), learned('b', addDays(NOW, 2)), learned('c', addDays(NOW, 30)), newReview('d', 'jp_de', 0)];
    const f = forecast(words, reviews, NOW);
    expect(f).toHaveLength(7);
    expect(f[0].count).toBe(1);
    expect(f[2].count).toBe(1);
    expect(f.reduce((s, x) => s + x.count, 0)).toBe(2);
  });
});
