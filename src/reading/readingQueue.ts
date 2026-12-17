// Lesefortschritt (pur, gut testbar): Schwierigkeit eines Satzes, Status, Tagesauswahl „Heute lesen“
// und Abgleich beim Übersetzen ins Japanische.

import type { Direction, Grade, ReadingCard, Token } from '../types';
import { newReadingCard, readingCardId, STATE } from '../lib/fsrs';
import { isDue, startOfDay, dayKey } from '../lib/session';
import { isKnown } from './readingCore';
import { kataToHira } from '../dict/dictCore';

// ------------------------------------------------------------------ Schwierigkeit

export type Level = 'leicht' | 'mittel' | 'schwer';
export const LEVELS: Level[] = ['leicht', 'mittel', 'schwer'];

export interface Difficulty {
  level: Level;
  /** Inhaltswörter, die (noch) nicht zu deinen gelernten Vokabeln gehören */
  unknown: number;
  /** Anzahl Inhaltswörter */
  length: number;
  /** Kanji, die in keiner deiner gelernten Vokabeln vorkommen */
  newKanji: number;
  /** Rohwert (höher = schwerer) */
  score: number;
}

const HAN = /\p{Script=Han}/gu;

/** Alle Kanji, die in bekannten Wörtern vorkommen. */
export function knownKanjiSet(known: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const w of known) for (const ch of w.match(HAN) ?? []) out.add(ch);
  return out;
}

/**
 * Schwierigkeit aus Länge, unbekannten Wörtern und unbekannten Kanji.
 * Die eigene Bewertung (FSRS-Lernstand der Lesekarte) verschiebt die Stufe:
 * oft nicht verstanden → schwerer, sicher gekonnt → leichter.
 */
export function difficultyOf(tokens: Token[], known: Set<string>, knownKanji: Set<string>, card?: ReadingCard): Difficulty {
  const content = tokens.filter((t) => t[3] === 1);
  const unknown = content.filter((t) => !isKnown(t, known)).length;
  const kanji = new Set(tokens.map((t) => t[0]).join('').match(HAN) ?? []);
  const newKanji = [...kanji].filter((k) => !knownKanji.has(k)).length;
  // Lange Texte auf Satzlänge umrechnen, sonst wäre jeder Text „schwer“
  const scale = content.length > 12 ? 12 / content.length : 1;
  const score = (unknown * 2 + content.length * 0.4 + newKanji * 0.5) * scale;
  let idx = score <= 3.5 ? 0 : score <= 7 ? 1 : 2;
  if (card && card.reps > 0) {
    if (card.lapses >= 2 || card.difficulty >= 7.5) idx++;
    else if (card.state === STATE.Review && card.stability >= 21) idx--;
  }
  const level = LEVELS[Math.max(0, Math.min(2, idx))];
  return { level, unknown, length: content.length, newKanji, score };
}

// ------------------------------------------------------------------ Status

export type ReadStatus = 'neu' | 'lernt' | 'sicher';

/** neu = nie bewertet, sicher = mind. 21 Tage Abstand, sonst lernt. */
export function readStatus(card: ReadingCard | undefined): ReadStatus {
  if (!card || card.deleted || card.state === STATE.New) return 'neu';
  if (card.state === STATE.Review && card.stability >= 21) return 'sicher';
  return 'lernt';
}

export const READ_GRADE_LABELS: Record<Direction, Record<Grade, string>> = {
  jp_de: { 1: 'Nicht verstanden', 2: 'Teilweise', 3: 'Verstanden', 4: 'Leicht' },
  de_jp: { 1: 'Falsch', 2: 'Mit Fehlern', 3: 'Richtig', 4: 'Leicht' },
};

// ------------------------------------------------------------------ Tagesauswahl

export interface SentenceLike {
  id: number;
  tokens: Token[];
}

export interface ReadingQueueInput {
  cards: ReadingCard[];
  sentences: SentenceLike[];
  /** ids der eigenen Texte, die es (noch) gibt */
  passageIds: Set<string>;
  known: Set<string>;
  newPerDay: number;
  translate: boolean;
  now: number;
  /** Zusätzliche neue Sätze über das Tagesziel hinaus */
  extraNew?: number;
}

export interface ReadingQueueParts {
  due: ReadingCard[];
  /** Neue Karten (noch nicht gespeichert – erst beim Bewerten) */
  fresh: ReadingCard[];
  /** Neue Sätze, die nur wegen des Tagesziels warten */
  heldBack: number;
}

/** Wie viele Lesekarten wurden heute zum ersten Mal bewertet (je Richtung)? */
export function newToday(cards: ReadingCard[], direction: Direction, now: number): number {
  const start = startOfDay(now);
  return cards.filter((c) => !c.deleted && c.direction === direction && c.history.length > 0 && c.history[0].t >= start).length;
}

/** Kleine, vom Tag abhängige Streuung, damit nicht jeden Tag dieselben Sätze oben stehen. */
function dayHash(id: number, now: number): number {
  let h = id ^ Number(dayKey(now).replace(/-/g, ''));
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/**
 * Passende neue Sätze: höchstens 2 unbekannte Wörter, mindestens 2 Inhaltswörter.
 * Am liebsten genau 1 neues Wort (lernt am meisten), dann 0, dann 2; innerhalb davon leichtere zuerst.
 */
export function rankNewSentences(sentences: SentenceLike[], known: Set<string>, exclude: Set<string>, now: number): SentenceLike[] {
  const knownKanji = knownKanjiSet(known);
  const pref = [1, 0, 2];
  return sentences
    .filter((s) => !exclude.has(String(s.id)))
    .map((s) => ({ s, d: difficultyOf(s.tokens, known, knownKanji) }))
    .filter(({ d }) => d.length >= 2 && d.unknown <= 2 && d.unknown < d.length)
    .sort(
      (a, b) =>
        pref.indexOf(a.d.unknown) - pref.indexOf(b.d.unknown) ||
        a.d.score + dayHash(a.s.id, now) * 2 - (b.d.score + dayHash(b.s.id, now) * 2),
    )
    .map((x) => x.s);
}

export function readingQueueParts(input: ReadingQueueInput): ReadingQueueParts {
  const { cards, sentences, passageIds, known, now } = input;
  const live = cards.filter((c) => !c.deleted);
  const sentenceIds = new Set(sentences.map((s) => String(s.id)));
  const exists = (c: ReadingCard) => (c.kind === 's' ? sentenceIds.has(c.ref) : passageIds.has(c.ref));

  const due = live
    .filter((c) => c.state !== STATE.New && exists(c) && (c.direction === 'jp_de' || input.translate) && isDue(c, now))
    .sort((a, b) => a.due - b.due);

  const extra = Math.max(0, input.extraNew ?? 0);
  const byId = new Map(live.map((c) => [c.id, c]));

  // Neue Sätze zum Lesen (JP → DE)
  const seen = new Set(live.filter((c) => c.kind === 's' && c.direction === 'jp_de' && c.state !== STATE.New).map((c) => c.ref));
  const remainingRead = Math.max(0, input.newPerDay - newToday(live, 'jp_de', now)) + extra;
  const candidates = rankNewSentences(sentences, known, seen, now);
  const freshRead = candidates
    .slice(0, remainingRead)
    .map((s) => byId.get(readingCardId('s', String(s.id), 'jp_de')) ?? newReadingCard('s', String(s.id), 'jp_de', now));

  // Übersetzen DE → JP: erst, wenn der Satz beim Lesen schon sicher verstanden wurde
  let freshTranslate: ReadingCard[] = [];
  if (input.translate) {
    const remaining = Math.max(0, input.newPerDay - newToday(live, 'de_jp', now)) + extra;
    freshTranslate = live
      .filter((c) => c.kind === 's' && c.direction === 'jp_de' && c.state === STATE.Review && sentenceIds.has(c.ref))
      .filter((c) => {
        const t = byId.get(readingCardId('s', c.ref, 'de_jp'));
        return !t || t.state === STATE.New;
      })
      .sort((a, b) => b.stability - a.stability || a.id.localeCompare(b.id))
      .slice(0, remaining)
      .map((c) => byId.get(readingCardId('s', c.ref, 'de_jp')) ?? newReadingCard('s', c.ref, 'de_jp', now));
  }

  // Abwechselnd lesen und übersetzen
  const fresh: ReadingCard[] = [];
  for (let i = 0; i < Math.max(freshRead.length, freshTranslate.length); i++) {
    if (freshRead[i]) fresh.push(freshRead[i]);
    if (freshTranslate[i]) fresh.push(freshTranslate[i]);
  }
  return { due, fresh, heldBack: Math.max(0, candidates.length - freshRead.length) };
}

// ------------------------------------------------------------------ Übersetzen DE → JP: Abgleich

/** Hiragana ohne Leerzeichen und Satzzeichen – zum groben Vergleich. */
function plain(s: string): string {
  return kataToHira(s).replace(/[\s、。！？!?,.「」『』・〜~ー]/g, '');
}

/**
 * Welche Inhaltswörter der Lösung kommen in der eigenen Antwort vor?
 * Geprüft wird die Schreibweise im Satz, die Grundform und die Lesung (in Kana).
 * Liefert je Token: true = getroffen, false = fehlt, null = kein Inhaltswort.
 */
export function compareTranslation(answer: string, tokens: Token[]): { hits: (boolean | null)[]; found: number; total: number } {
  const a = plain(answer);
  const hits = tokens.map((t) => {
    if (t[3] !== 1) return null;
    const forms = [t[0], t[1], t[2]].map(plain).filter((f) => f.length > 0);
    // Verben/Adjektive: Stamm der Grundform genügt (食べる ≈ 食べました)
    const stem = t[1].length >= 2 && /[うくぐすつぬぶむるい]$/.test(t[1]) ? plain(t[1].slice(0, -1)) : '';
    const stemOk = /\p{Script=Han}/u.test(stem) || stem.length >= 2;
    return forms.some((f) => a.includes(f)) || (stemOk && a.includes(stem));
  });
  const content = hits.filter((h) => h !== null);
  return { hits, found: content.filter(Boolean).length, total: content.length };
}
