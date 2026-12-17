// Kleine Bausteine fürs Lesen: Bewertungsknöpfe, Quellenangabe, Status/Stufe, Live-Lesekarten.

import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Direction, Grade, ReadingCard } from '../types';
import { formatInterval, previewIntervals } from '../lib/fsrs';
import { tatoebaLink, type ExampleSentence } from './tatoeba';
import { READ_GRADE_LABELS, readStatus, type Level } from './readingQueue';

/** Alle nicht gelöschten Lesekarten (live). */
export function useReadingCards(): ReadingCard[] | undefined {
  return useLiveQuery(async () => (await db.reading.toArray()).filter((c) => !c.deleted), []);
}

export function ReadingGrades({ card, direction, onRate }: { card: ReadingCard; direction: Direction; onRate: (g: Grade) => void }) {
  const intervals = previewIntervals(card, Date.now());
  return (
    <div className="grades">
      {([1, 2, 3, 4] as Grade[]).map((g) => (
        <button key={g} type="button" className={`grade g${g}`} onClick={() => onRate(g)}>
          <b>{READ_GRADE_LABELS[direction][g]}</b>
          <small>{formatInterval(intervals[g])}</small>
        </button>
      ))}
    </div>
  );
}

export function LevelBadge({ level }: { level: Level }) {
  return <span className={`level level-${level}`}>{level}</span>;
}

export function StatusBadge({ card }: { card: ReadingCard | undefined }) {
  const s = readStatus(card);
  if (s === 'neu') return null;
  return <span className={`status s-${s}`}>{s === 'sicher' ? '✓ sicher' : 'gelesen'}</span>;
}

export function TatoebaCredit({ s }: { s: ExampleSentence }) {
  return (
    <p className="muted small credit">
      Satz{' '}
      <a href={tatoebaLink(s.id)} target="_blank" rel="noreferrer">
        #{s.id}
      </a>
      {s.jaUser && ` von ${s.jaUser}`}, Übersetzung{' '}
      <a href={tatoebaLink(s.deId)} target="_blank" rel="noreferrer">
        #{s.deId}
      </a>
      {s.deUser && ` von ${s.deUser}`} · Quelle: Tatoeba, CC BY 2.0 FR
    </p>
  );
}
