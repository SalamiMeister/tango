// Meilensteine: was hast du schon erreicht, was kommt als Nächstes? (pur, gut testbar)
// Alles wird aus den Lerndaten berechnet – nichts muss extra gespeichert werden.
// Nur „schon gefeiert“ merkt sich das Gerät (siehe MilestoneWatcher).

import type { ReadingCard, Review, Word } from '../types';
import { STATE } from './fsrs';
import { activitySummary, ratingsPerDay } from './stats';
import { wordStatus } from './session';

export type MilestoneGroup = 'gelernt' | 'sicher' | 'tage' | 'serie' | 'karten' | 'lesen' | 'uebersetzt' | 'lektion';

export interface Milestone {
  id: string;
  group: MilestoneGroup;
  icon: string;
  title: string;
  value: number;
  target: number;
  achieved: boolean;
}

export const GROUP_LABELS: Record<MilestoneGroup, string> = {
  gelernt: 'Wörter kennengelernt',
  sicher: 'Wörter sicher',
  tage: 'Lerntage',
  serie: 'Tage am Stück',
  karten: 'Karten geübt',
  lesen: 'Sätze gelesen',
  uebersetzt: 'Sätze übersetzt',
  lektion: 'Lektionen',
};

const LADDERS: { group: Exclude<MilestoneGroup, 'lektion'>; icon: string; targets: number[]; title: (n: number) => string }[] = [
  { group: 'gelernt', icon: '🌱', targets: [10, 50, 100, 250, 500, 750, 1000, 1500, 2000, 3000], title: (n) => `${n} Wörter kennengelernt` },
  { group: 'sicher', icon: '🌸', targets: [10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000], title: (n) => `${n} Wörter sicher` },
  { group: 'tage', icon: '📅', targets: [3, 7, 14, 30, 50, 100, 200, 365, 500], title: (n) => `${n} Lerntage` },
  { group: 'serie', icon: '🔥', targets: [7, 30, 100, 365], title: (n) => `${n} Tage am Stück` },
  { group: 'karten', icon: '🃏', targets: [100, 500, 1000, 2500, 5000, 10000, 25000, 50000], title: (n) => `${n.toLocaleString('de-DE')} Karten geübt` },
  { group: 'lesen', icon: '📖', targets: [10, 50, 100, 250, 500, 1000], title: (n) => `${n} Sätze gelesen` },
  { group: 'uebersetzt', icon: '✍️', targets: [10, 50, 100, 250, 500], title: (n) => `${n} Sätze übersetzt` },
];

/** Ab so vielen Wörtern zählt eine Lektion für „komplett“. */
const MIN_LESSON_WORDS = 5;

export interface MilestoneInput {
  words: Word[];
  reviews: Review[];
  reading: ReadingCard[];
  now: number;
}

export function milestones({ words, reviews, reading, now }: MilestoneInput): Milestone[] {
  const live = reviews.filter((r) => !r.deleted);
  const byWord = new Map<string, Review[]>();
  for (const r of live) byWord.set(r.word_id, [...(byWord.get(r.word_id) ?? []), r]);
  const active = words.filter((w) => !w.deleted && w.active);
  const status = new Map(active.map((w) => [w.id, wordStatus(byWord.get(w.id) ?? [])]));

  const activity = activitySummary(ratingsPerDay([...live, ...reading]), now);
  const liveReading = reading.filter((c) => !c.deleted && c.state !== STATE.New);
  const values: Record<Exclude<MilestoneGroup, 'lektion'>, number> = {
    gelernt: [...status.values()].filter((s) => s !== 'neu').length,
    sicher: [...status.values()].filter((s) => s === 'sicher').length,
    tage: activity.totalDays,
    serie: activity.longest,
    karten: activity.totalRatings,
    lesen: liveReading.filter((c) => c.direction === 'jp_de').length,
    uebersetzt: liveReading.filter((c) => c.direction === 'de_jp').length,
  };

  const out: Milestone[] = [];
  for (const l of LADDERS) {
    for (const target of l.targets) {
      const value = values[l.group];
      out.push({ id: `${l.group}-${target}`, group: l.group, icon: l.icon, title: l.title(target), value, target, achieved: value >= target });
    }
  }

  // Lektionen: erst „alle Wörter gelernt“, später „alle Wörter sicher“
  const lessons = new Map<number, string[]>();
  for (const w of active) if (w.lesson !== undefined) lessons.set(w.lesson, [...(lessons.get(w.lesson) ?? []), w.id]);
  for (const [lesson, ids] of [...lessons.entries()].sort(([a], [b]) => a - b)) {
    if (ids.length < MIN_LESSON_WORDS) continue;
    const learned = ids.filter((id) => status.get(id) !== 'neu').length;
    const sicher = ids.filter((id) => status.get(id) === 'sicher').length;
    out.push({
      id: `lektion-${lesson}-gelernt`,
      group: 'lektion',
      icon: '🎓',
      title: `Lektion ${lesson} komplett gelernt`,
      value: learned,
      target: ids.length,
      achieved: learned === ids.length,
    });
    out.push({
      id: `lektion-${lesson}-sicher`,
      group: 'lektion',
      icon: '🏅',
      title: `Lektion ${lesson} sitzt sicher`,
      value: sicher,
      target: ids.length,
      achieved: sicher === ids.length,
    });
  }
  return out;
}

/** Je Gruppe das nächste offene Ziel (für „Als Nächstes“). Lektionen: die am weitesten fortgeschrittene. */
export function nextGoals(list: Milestone[]): Milestone[] {
  const out: Milestone[] = [];
  const seen = new Set<MilestoneGroup>();
  for (const m of list) {
    if (m.achieved || m.group === 'lektion' || seen.has(m.group)) continue;
    // Gruppen ohne jeden Fortschritt (z. B. nie übersetzt) nicht aufdrängen
    if (m.value === 0) continue;
    seen.add(m.group);
    out.push(m);
  }
  const lessonGoal = list
    .filter((m) => m.group === 'lektion' && !m.achieved && m.value > 0)
    .sort((a, b) => b.value / b.target - a.value / a.target)[0];
  if (lessonGoal) out.push(lessonGoal);
  return out;
}

/** Neu erreichte Meilensteine gegenüber den schon gefeierten. Ist bei Lektionen „sicher“ neu, entfällt „gelernt“ (nicht doppelt feiern). */
export function newlyAchieved(list: Milestone[], celebrated: Set<string>): Milestone[] {
  const fresh = list.filter((m) => m.achieved && !celebrated.has(m.id));
  // Pro Leiter nur den höchsten zeigen (z. B. nach langer Offline-Zeit)
  const best = new Map<string, Milestone>();
  for (const m of fresh) {
    const key = m.group === 'lektion' ? m.id.replace(/-(gelernt|sicher)$/, '') : m.group;
    const prev = best.get(key);
    if (!prev || m.target >= prev.target) best.set(key, m);
  }
  return [...best.values()];
}
