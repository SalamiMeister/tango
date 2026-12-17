// Berechnungen für die Statistik-Seite (pur, gut testbar).
// Grundlage ist der Bewertungsverlauf (history) jeder Karte: {t: Zeitpunkt, r: Bewertung, s: Zustand davor}.

import type { FsrsState, Review, SyncFields, Word } from '../types';
import { STATE } from './fsrs';
import { dayKey, isDue, startOfDay, wordStatus } from './session';

const DAY = 86_400_000;

/** Lokaler Tag um `n` Tage verschoben (sommerzeitfest). */
export function addDays(t: number, n: number): number {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/** Anzahl Bewertungen je Tag („2026-12-17“ → 34). */
export function ratingsPerDay(reviews: (FsrsState & SyncFields)[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of reviews) {
    if (r.deleted) continue;
    for (const h of r.history) {
      const k = dayKey(h.t);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  }
  return m;
}

export interface ActivitySummary {
  /** Tage in Folge bis heute (oder bis gestern, wenn heute noch nichts gelernt wurde) */
  streak: number;
  /** Längste Serie überhaupt */
  longest: number;
  /** Lerntage in den letzten `window` Tagen */
  learnedDays: number;
  /** Ausgelassene Tage in den letzten `window` Tagen (erst ab dem ersten Lerntag gezählt; heute zählt nicht) */
  missedDays: number;
  /** Lerntage insgesamt */
  totalDays: number;
  /** Bewertungen insgesamt */
  totalRatings: number;
  /** Bewertungen heute */
  today: number;
}

export function activitySummary(perDay: Map<string, number>, now: number, window = 30): ActivitySummary {
  const today = dayKey(now);
  const days = [...perDay.keys()].sort();
  // Längste Serie: sortierte Tage durchgehen
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of days) {
    run = prev !== null && dayKey(addDays(keyToTime(prev), 1)) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }
  // Aktuelle Serie
  let streak = 0;
  let t = perDay.has(today) ? now : addDays(now, -1);
  while (perDay.has(dayKey(t))) {
    streak++;
    t = addDays(t, -1);
  }
  // Letzte `window` Tage
  const first = days[0];
  let learnedDays = 0;
  let missedDays = 0;
  for (let i = 0; i < window; i++) {
    const k = dayKey(addDays(now, -i));
    if (perDay.has(k)) learnedDays++;
    else if (i > 0 && first !== undefined && k > first) missedDays++;
  }
  let totalRatings = 0;
  for (const n of perDay.values()) totalRatings += n;
  return {
    streak,
    longest,
    learnedDays,
    missedDays,
    totalDays: days.length,
    totalRatings,
    today: perDay.get(today) ?? 0,
  };
}

function keyToTime(k: string): number {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

export interface HeatDay {
  key: string;
  count: number;
  /** Zukünftige Tage der aktuellen Woche */
  future: boolean;
}

/**
 * Kalender der letzten `weeks` Wochen (Montag bis Sonntag), älteste Woche zuerst.
 * Jede Woche ist ein Array mit 7 Tagen.
 */
export function heatmap(perDay: Map<string, number>, now: number, weeks = 18): HeatDay[][] {
  const todayStart = startOfDay(now);
  const weekday = (new Date(now).getDay() + 6) % 7; // Montag = 0
  const monday = addDays(todayStart, -weekday);
  const out: HeatDay[][] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const week: HeatDay[] = [];
    for (let d = 0; d < 7; d++) {
      const t = addDays(monday, d - 7 * w);
      const key = dayKey(t);
      week.push({ key, count: perDay.get(key) ?? 0, future: t > todayStart });
    }
    out.push(week);
  }
  return out;
}

/** Intensitätsstufe 0–4 für die Kästchenfarbe. */
export function heatLevel(count: number): number {
  if (count <= 0) return 0;
  if (count < 10) return 1;
  if (count < 30) return 2;
  if (count < 60) return 3;
  return 4;
}

export interface StatusCounts {
  neu: number;
  lernt: number;
  sicher: number;
  total: number;
}

function emptyCounts(): StatusCounts {
  return { neu: 0, lernt: 0, sicher: 0, total: 0 };
}

/** Lernstand aller aktiven Vokabeln, insgesamt und je Lektion. */
export function progressByStatus(
  words: Word[],
  reviews: Review[],
): { all: StatusCounts; byLesson: { lesson: number | undefined; counts: StatusCounts }[] } {
  const byWord = new Map<string, Review[]>();
  for (const r of reviews) if (!r.deleted) byWord.set(r.word_id, [...(byWord.get(r.word_id) ?? []), r]);
  const all = emptyCounts();
  const lessons = new Map<number | undefined, StatusCounts>();
  for (const w of words) {
    if (w.deleted || !w.active) continue;
    const s = wordStatus(byWord.get(w.id) ?? []);
    const c = lessons.get(w.lesson) ?? emptyCounts();
    c[s]++;
    c.total++;
    lessons.set(w.lesson, c);
    all[s]++;
    all.total++;
  }
  const byLesson = [...lessons.entries()]
    .sort(([a], [b]) => (a ?? 9999) - (b ?? 9999))
    .map(([lesson, counts]) => ({ lesson, counts }));
  return { all, byLesson };
}

export interface WeekBar {
  /** Montag der Woche */
  start: number;
  /** Vokabeln, die in dieser Woche zum ersten Mal gelernt wurden */
  newWords: number;
  /** Bewertungen in dieser Woche */
  ratings: number;
}

/** Wochenverlauf der letzten `weeks` Wochen, älteste zuerst. */
export function weeklyProgress(reviews: Review[], now: number, weeks = 12): WeekBar[] {
  const weekday = (new Date(now).getDay() + 6) % 7;
  const monday = addDays(startOfDay(now), -weekday);
  const starts = Array.from({ length: weeks }, (_, i) => addDays(monday, -7 * (weeks - 1 - i)));
  const bars: WeekBar[] = starts.map((start) => ({ start, newWords: 0, ratings: 0 }));
  const indexOf = (t: number) => {
    for (let i = bars.length - 1; i >= 0; i--) if (t >= bars[i].start) return i;
    return -1;
  };
  const firstSeen = new Map<string, number>();
  for (const r of reviews) {
    if (r.deleted) continue;
    for (const h of r.history) {
      const i = indexOf(h.t);
      if (i >= 0) bars[i].ratings++;
    }
    const first = r.history[0]?.t;
    if (first !== undefined) firstSeen.set(r.word_id, Math.min(first, firstSeen.get(r.word_id) ?? Infinity));
  }
  for (const t of firstSeen.values()) {
    const i = indexOf(t);
    if (i >= 0) bars[i].newWords++;
  }
  return bars;
}

/**
 * Trefferquote bei Wiederholungen der letzten `days` Tage:
 * Anteil „gewusst“ (Schwer/Gut/Leicht) bei Karten, die schon gelernt waren.
 */
export function retention(reviews: (FsrsState & SyncFields)[], now: number, days = 30): { rate: number | null; count: number } {
  const since = now - days * DAY;
  let ok = 0;
  let count = 0;
  for (const r of reviews) {
    if (r.deleted) continue;
    for (const h of r.history) {
      if (h.t < since || h.s !== STATE.Review) continue;
      count++;
      if (h.r >= 2) ok++;
    }
  }
  return { rate: count ? ok / count : null, count };
}

/** Fällige Karten der nächsten `days` Tage (Tag 0 = heute inkl. überfällige). */
export function forecast(words: Word[], reviews: Review[], now: number, days = 7): { day: number; count: number }[] {
  const active = new Set(words.filter((w) => !w.deleted && w.active).map((w) => w.id));
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(startOfDay(now), i), count: 0 }));
  const end = addDays(startOfDay(now), days);
  for (const r of reviews) {
    if (r.deleted || r.state === STATE.New || !active.has(r.word_id)) continue;
    if (isDue(r, now)) {
      out[0].count++;
      continue;
    }
    if (r.due >= end) continue;
    for (let i = days - 1; i >= 0; i--) {
      if (r.due >= out[i].day) {
        out[i].count++;
        break;
      }
    }
  }
  return out;
}
