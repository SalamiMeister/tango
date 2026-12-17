// Feiert neu erreichte Meilensteine mit einer kleinen Anzeige (nicht während des Lernens).
// Welche schon gefeiert wurden, merkt sich jedes Gerät selbst. Beim allerersten Mal
// (oder auf einem neuen Gerät nach dem ersten Sync) wird still übernommen, was schon erreicht ist.

import { useEffect, useMemo, useState } from 'react';
import { useReviews, useWords } from '../hooks';
import { useReadingCards } from '../reading/ReadingParts';
import { milestones, newlyAchieved, type Milestone } from '../lib/milestones';
import { getPref, setPref } from '../lib/localPrefs';
import { navigate } from '../router';

const PREF = 'milestonesCelebrated';

export function MilestoneWatcher() {
  const words = useWords();
  const reviews = useReviews();
  const reading = useReadingCards();
  const [show, setShow] = useState<Milestone[] | null>(null);

  const list = useMemo(
    () => (words && reviews && reading ? milestones({ words, reviews, reading, now: Date.now() }) : null),
    [words, reviews, reading],
  );

  useEffect(() => {
    if (!list || show) return;
    const achieved = list.filter((m) => m.achieved).map((m) => m.id);
    const stored = getPref<string[] | null>(PREF, null);
    if (stored === null) {
      // Erstes Mal: nichts nachfeiern. Bei leerer Datenbank (neues Gerät vor dem Sync) noch warten.
      if (words && words.length > 0) setPref(PREF, achieved);
      return;
    }
    const fresh = newlyAchieved(list, new Set(stored));
    if (fresh.length) {
      setPref(PREF, [...new Set([...stored, ...achieved])]);
      setShow(fresh);
    }
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show) return null;
  const [main, ...more] = show;

  return (
    <div className="milestone-backdrop" role="dialog" aria-modal="true" aria-label="Meilenstein erreicht" onClick={() => setShow(null)}>
      <div className="petals" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.35}s`, animationDuration: `${3 + (i % 4) * 0.6}s` }}>
            🌸
          </span>
        ))}
      </div>
      <div className="milestone-card" onClick={(e) => e.stopPropagation()}>
        <div className="milestone-icon">{main.icon}</div>
        <p className="muted small">Meilenstein erreicht</p>
        <h2>{main.title}</h2>
        {more.length > 0 && (
          <ul className="milestone-more">
            {more.map((m) => (
              <li key={m.id}>
                {m.icon} {m.title}
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <button type="button" className="primary grow" onClick={() => setShow(null)} autoFocus>
            Weiter
          </button>
          <button
            type="button"
            className="grow"
            onClick={() => {
              setShow(null);
              navigate('/statistik');
            }}
          >
            Alle ansehen
          </button>
        </div>
      </div>
    </div>
  );
}
