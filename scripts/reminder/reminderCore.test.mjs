import { describe, expect, it } from 'vitest';
import { activity, daysBetween, decide, decideWeekly, localDay, localHour, localWeekday, message, SCHEDULE, streakUntilYesterday, summary, weeklyMessage, weekSummary } from './reminderCore.mjs';

const TZ = 'Europe/Berlin';
// 17.12.2026, 19:20 Uhr in Berlin (= 18:20 UTC)
const NOW = Date.UTC(2026, 11, 17, 18, 20);
const DAY = 86_400_000;

describe('Zeit-Helfer', () => {
  it('lokales Datum und Stunde in der Zeitzone', () => {
    expect(localDay(NOW, TZ)).toBe('2026-12-17');
    expect(localHour(NOW, TZ)).toBe(19);
    // 23:30 UTC ist in Berlin schon der nächste Tag
    expect(localDay(Date.UTC(2026, 11, 17, 23, 30), TZ)).toBe('2026-12-18');
    expect(daysBetween('2026-12-14', '2026-12-17')).toBe(3);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2); // über die Sommerzeit-Umstellung
  });
});

describe('decide – wann wird erinnert?', () => {
  const base = { now: NOW, tz: TZ, hour: 19, lastSent: null };
  const learnedDaysAgo = (n) => NOW - n * DAY;

  it('heute schon geübt → keine Erinnerung', () => {
    expect(decide({ ...base, lastActive: NOW - 3600_000 }).send).toBe(false);
  });
  it('gestern zuletzt geübt → Erinnerung ab der gewünschten Uhrzeit', () => {
    expect(decide({ ...base, lastActive: learnedDaysAgo(1) })).toEqual({ send: true, idle: 1 });
    expect(decide({ ...base, hour: 20, lastActive: learnedDaysAgo(1) }).send).toBe(false);
  });
  it('höchstens einmal am Tag, nicht spät abends', () => {
    expect(decide({ ...base, lastSent: '2026-12-17', lastActive: learnedDaysAgo(1) }).send).toBe(false);
    const late = Date.UTC(2026, 11, 17, 22, 30); // 23:30 Berlin
    expect(decide({ ...base, now: late, lastActive: late - DAY }).send).toBe(false);
  });
  it('verspäteter Lauf: wird nachgeholt, solange es noch nicht zu spät ist', () => {
    const later = Date.UTC(2026, 11, 17, 20, 50); // 21:50 Berlin, gewünscht 19 Uhr
    expect(decide({ ...base, now: later, lastActive: later - DAY }).send).toBe(true);
  });
  it('je länger die Pause, desto seltener', () => {
    const sentOn = [];
    for (let idle = 0; idle <= 70; idle++) {
      if (decide({ ...base, lastActive: learnedDaysAgo(idle) }).send) sentOn.push(idle);
    }
    expect(sentOn).toEqual(SCHEDULE);
    expect(sentOn.slice(0, 3)).toEqual([1, 2, 3]); // die ersten Tage täglich
    expect(sentOn.at(-1)).toBeLessThanOrEqual(63); // danach Ruhe
  });
  it('noch nie geübt: ab dem Tag nach dem Einschalten', () => {
    expect(decide({ ...base, lastActive: null, subscribedAt: NOW - 1000 }).send).toBe(false);
    expect(decide({ ...base, lastActive: null, subscribedAt: NOW - DAY }).send).toBe(true);
  });
});

describe('summary und message', () => {
  const snapshot = {
    words: [
      { id: 'a', active: true, deleted: false },
      { id: 'b', active: true, deleted: false },
      { id: 'c', active: false, deleted: false },
    ],
    reviews: [
      { word_id: 'a', state: 2, due: NOW - 1000, deleted: false, history: [{ t: NOW - 2 * DAY }] },
      { word_id: 'a', state: 2, due: NOW + DAY, deleted: false, history: [{ t: NOW - 3 * DAY }] },
      { word_id: 'b', state: 0, due: 0, deleted: false, history: [] },
      { word_id: 'c', state: 2, due: NOW - 1000, deleted: false, history: [] },
    ],
    reading: [{ state: 2, due: NOW - 1000, deleted: false, history: [{ t: NOW - 4 * DAY }] }],
    settings: [{ key: 'main', value: { newPerDay: 20 } }],
  };

  it('zählt fällige Karten aktiver Wörter, neue und Lesekarten', () => {
    expect(summary(snapshot, NOW)).toEqual({ due: 1, fresh: 1, reading: 1 });
  });
  it('letzte Aktivität und Serie', () => {
    const a = activity(snapshot, TZ);
    expect(a.last).toBe(NOW - 2 * DAY);
    expect(streakUntilYesterday(a.days, '2026-12-16')).toBe(3); // 15., 14., 13.
  });
  it('Texte je nach Pause', () => {
    const sum = { due: 14, fresh: 5, reading: 0 };
    expect(message({ idle: 1, streak: 12, sum })).toEqual({
      title: 'Zeit für Japanisch 🌸',
      body: '14 Karten fällig, 5 neue Vokabeln. Halte deine Serie von 12 Tagen!',
    });
    expect(message({ idle: 2, streak: 0, sum }).title).toBe('Schon 2 Tage Pause');
    expect(message({ idle: 7, streak: 0, sum }).body).toBe('14 Karten warten auf dich – fang einfach mit ein paar an.');
    expect(message({ idle: 28, streak: 0, sum }).body).toMatch(/Seit 4 Wochen Pause/);
    expect(message({ idle: 1, streak: 0, sum: { due: 0, fresh: 0, reading: 0 } }).body).toBe('Ein paar Minuten Japanisch?');
  });
});

describe('Wochenrückblick', () => {
  // Sonntag, 20.12.2026, 19:30 Berlin
  const SUN = Date.UTC(2026, 11, 20, 18, 30);
  const snapshot = {
    reviews: [
      // neu in dieser Woche (Di + Mi)
      { word_id: 'a', deleted: false, history: [{ t: SUN - 5 * DAY }, { t: SUN - 4 * DAY }] },
      // alt, aber diese Woche wiederholt (Mi)
      { word_id: 'b', deleted: false, history: [{ t: SUN - 30 * DAY }, { t: SUN - 4 * DAY }] },
      // nur letzte Woche
      { word_id: 'c', deleted: false, history: [{ t: SUN - 8 * DAY }] },
    ],
    reading: [{ direction: 'jp_de', deleted: false, history: [{ t: SUN - 1 * DAY }] }],
  };

  it('Wochentag und Woche ab Montag', () => {
    expect(localWeekday(SUN, TZ)).toBe(7);
    expect(localWeekday(NOW, TZ)).toBe(4); // Donnerstag
    expect(weekSummary(snapshot, SUN, TZ)).toEqual({ days: 3, ratings: 4, newWords: 1, sentences: 1, practicedToday: false });
  });

  it('nur sonntags ab der Uhrzeit, einmal', () => {
    expect(decideWeekly({ now: SUN, tz: TZ, hour: 19, lastWeekly: null })).toBe(true);
    expect(decideWeekly({ now: SUN, tz: TZ, hour: 20, lastWeekly: null })).toBe(false);
    expect(decideWeekly({ now: SUN, tz: TZ, hour: 19, lastWeekly: '2026-12-20' })).toBe(false);
    expect(decideWeekly({ now: NOW, tz: TZ, hour: 19, lastWeekly: null })).toBe(false);
  });

  it('Text', () => {
    const m = weeklyMessage({ days: 3, ratings: 4, newWords: 1, sentences: 1, practicedToday: false }, { due: 7 });
    expect(m.title).toBe('Deine Woche 🌸');
    expect(m.body).toBe('3 Lerntage, 4 Karten, 1 neues Wort, 1 Satz gelesen. Dein Bäumchen hat 1 neue Knospe 🌸 Heute warten noch 7 Karten.');
    expect(weeklyMessage({ days: 6, ratings: 300, newWords: 0, sentences: 0, practicedToday: true }, { due: 7 })).toEqual({
      title: 'Starke Woche! 🎉',
      body: '6 Lerntage, 300 Karten.',
    });
  });
});
