import { describe, expect, it } from 'vitest';
import { milestones, newlyAchieved, nextGoals } from './milestones';
import { multiplier } from '../learn/SprintGame';
import type { ReadingCard, Review, Word } from '../types';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 17, 18).getTime();

function word(id: string, lesson?: number): Word {
  return { id, kana: id, meaning_de: [id], tags: [], active: true, created_at: 0, updated_at: 0, deleted: false, lesson };
}

function review(word_id: string, state: number, stability: number, times: number[]): Review {
  return {
    id: `${word_id}:jp_de`,
    word_id,
    direction: 'jp_de',
    due: NOW + DAY,
    stability,
    difficulty: 5,
    scheduled_days: 0,
    learning_steps: 0,
    reps: times.length,
    lapses: 0,
    state,
    last_review: times.at(-1),
    history: times.map((t) => ({ t, r: 3, s: 2 })),
    updated_at: 0,
    deleted: false,
  } as Review;
}

describe('milestones', () => {
  // 12 Wörter in Lektion 1: 10 sicher, 2 gelernt; an 3 Tagen hintereinander geübt
  const words = Array.from({ length: 12 }, (_, i) => word(`w${i}`, 1));
  const reviews = words.map((w, i) => review(w.id, 2, i < 10 ? 30 : 3, [NOW - 2 * DAY, NOW - DAY, NOW]));
  const list = milestones({ words, reviews, reading: [] as ReadingCard[], now: NOW });
  const byId = new Map(list.map((m) => [m.id, m]));

  it('zählt kennengelernte und sichere Wörter, Lerntage, Karten', () => {
    expect(byId.get('gelernt-10')?.achieved).toBe(true);
    expect(byId.get('gelernt-50')?.achieved).toBe(false);
    expect(byId.get('sicher-10')?.achieved).toBe(true);
    expect(byId.get('sicher-25')?.value).toBe(10);
    expect(byId.get('tage-3')?.achieved).toBe(true);
    expect(byId.get('karten-100')?.value).toBe(36);
  });

  it('Lektionen: komplett gelernt, aber noch nicht ganz sicher', () => {
    expect(byId.get('lektion-1-gelernt')?.achieved).toBe(true);
    expect(byId.get('lektion-1-sicher')).toMatchObject({ achieved: false, value: 10, target: 12 });
  });

  it('nächste Ziele: je Gruppe eins, ohne Gruppen ganz ohne Fortschritt', () => {
    const goals = nextGoals(list).map((m) => m.id);
    expect(goals).toContain('gelernt-50');
    expect(goals).toContain('sicher-25');
    expect(goals).toContain('lektion-1-sicher');
    expect(goals.some((id) => id.startsWith('lesen'))).toBe(false);
  });

  it('neu erreicht: pro Leiter nur der höchste, schon gefeierte nicht', () => {
    const fresh = newlyAchieved(list, new Set(['tage-3']));
    const ids = fresh.map((m) => m.id);
    expect(ids).toContain('gelernt-10');
    expect(ids).toContain('lektion-1-gelernt');
    expect(ids).not.toContain('tage-3');
    expect(newlyAchieved(list, new Set(list.filter((m) => m.achieved).map((m) => m.id)))).toEqual([]);
  });
});

describe('Sprint-Bonus', () => {
  it('ab 5 in Folge doppelt, ab 10 dreifach', () => {
    expect([0, 4, 5, 9, 10, 30].map(multiplier)).toEqual([1, 1, 2, 2, 3, 3]);
  });
});
