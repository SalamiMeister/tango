// Lesen: „Heute“ (tägliche Auswahl mit Wiederholungen), alle Beispielsätze (Tatoeba)
// mit Schwierigkeit und Lesestatus, und eigene Texte.

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { navigate, type Route } from '../router';
import type { ReadingCard } from '../types';
import { knownRatio } from '../reading/readingCore';
import { examplesCached, loadExamples, type ExampleSentence } from '../reading/tatoeba';
import { useKnownSet } from '../reading/useKnown';
import { getPref, setPref } from '../lib/localPrefs';
import { setSentenceOrder } from '../reading/sentenceOrder';
import { difficultyOf, knownKanjiSet, LEVELS, readingQueueParts, readStatus, type Level } from '../reading/readingQueue';
import { LevelBadge, StatusBadge, useReadingCards } from '../reading/ReadingParts';
import { readingCardId } from '../lib/fsrs';
import { useSettings } from '../hooks';

type Tab = 'heute' | 'alle' | 'texte';

export function ReadingList({ route }: { route: Route }) {
  const q = route.query.get('tab');
  const tab: Tab = q === 'texte' ? 'texte' : q === 'alle' ? 'alle' : 'heute';
  const examples = useExamples();
  const tabs: [Tab, string][] = [
    ['heute', 'Heute'],
    ['alle', 'Alle Sätze'],
    ['texte', 'Meine Texte'],
  ];
  return (
    <div className="page reading-list">
      <h2>Lesen</h2>
      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => navigate(id === 'heute' ? '/lesen' : `/lesen?tab=${id}`)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'texte' ? (
        <Texts />
      ) : !examples.data ? (
        <LoadExamples state={examples} />
      ) : tab === 'heute' ? (
        <Today examples={examples.data} />
      ) : (
        <Sentences examples={examples.data} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Beispielsätze laden

interface ExamplesState {
  data: ExampleSentence[] | null;
  loading: boolean;
  error: string;
  load: () => void;
}

function useExamples(): ExamplesState {
  const [data, setData] = useState<ExampleSentence[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    setLoading(true);
    try {
      setData(await loadExamples());
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  };
  // Schon im Offline-Speicher? Dann direkt laden.
  useEffect(() => {
    examplesCached().then((c) => {
      if (c) load();
    });
  }, []);
  return { data, loading, error, load };
}

function LoadExamples({ state }: { state: ExamplesState }) {
  return (
    <div className="card">
      <p>
        Über 49.000 japanische Beispielsätze mit deutscher Übersetzung von{' '}
        <a href="https://tatoeba.org" target="_blank" rel="noreferrer">
          Tatoeba
        </a>
        . Die App sucht jeden Tag ein paar Sätze aus, die du mit deinen Vokabeln schon (fast) lesen kannst.
      </p>
      <button type="button" className="primary" onClick={state.load} disabled={state.loading}>
        {state.loading ? 'Lade … (ca. 5 MB)' : 'Beispielsätze laden (ca. 5 MB, einmalig)'}
      </button>
      {state.error && <p className="error">{state.error}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ Heute

function Today({ examples }: { examples: ExampleSentence[] }) {
  const { known } = useKnownSet();
  const cards = useReadingCards();
  const settings = useSettings();
  const passages = useLiveQuery(async () => (await db.passages.toArray()).filter((p) => !p.deleted), []);

  const parts = useMemo(() => {
    if (!known || !cards || !passages) return null;
    return readingQueueParts({
      cards,
      sentences: examples,
      passageIds: new Set(passages.map((p) => p.id)),
      known,
      newPerDay: settings.readNewPerDay,
      translate: settings.readTranslate,
      now: Date.now(),
    });
  }, [known, cards, passages, examples, settings.readNewPerDay, settings.readTranslate]);

  if (!parts || !cards) return <p className="muted">Lade …</p>;

  const total = parts.due.length + parts.fresh.length;
  const freshRead = parts.fresh.filter((c) => c.direction === 'jp_de').length;
  const freshTranslate = parts.fresh.length - freshRead;
  const read = cards.filter((c) => c.direction === 'jp_de' && c.state !== 0);
  const translated = cards.filter((c) => c.direction === 'de_jp' && c.state !== 0);
  const sicher = read.filter((c) => readStatus(c) === 'sicher').length;
  const recent = [...read].sort((a, b) => (b.last_review ?? 0) - (a.last_review ?? 0)).slice(0, 5);
  const byId = new Map(examples.map((s) => [String(s.id), s]));

  return (
    <>
      <button type="button" className="primary huge" onClick={() => navigate('/lesen/heute')} disabled={total === 0}>
        {total > 0 ? `Heute lesen (${total})` : 'Für heute alles gelesen 🎉'}
        <small>
          {parts.due.length} Wiederholungen · {freshRead} neue Sätze
          {freshTranslate > 0 && ` · ${freshTranslate} zum Übersetzen`}
        </small>
      </button>
      {total === 0 && parts.heldBack > 0 && (
        <button type="button" className="extra-new" onClick={() => navigate(`/lesen/heute?extraNeu=${settings.readNewPerDay}`)}>
          Noch {Math.min(settings.readNewPerDay, parts.heldBack)} weitere neue Sätze
        </button>
      )}

      <div className="stats">
        <div>
          <b>{read.length}</b>
          <span>Sätze gelesen</span>
        </div>
        <div>
          <b>{sicher}</b>
          <span>davon sicher verstanden</span>
        </div>
        <div>
          <b>{translated.length}</b>
          <span>ins Japanische übersetzt</span>
        </div>
        <div>
          <b>{parts.heldBack + freshRead}</b>
          <span>passende neue Sätze</span>
        </div>
      </div>

      <p className="muted small">
        Jeden Tag {settings.readNewPerDay} neue Sätze, die zu deinen Vokabeln passen (am liebsten mit genau einem neuen
        Wort). Gelesene Sätze kommen wieder, wenn du sie zu vergessen drohst
        {settings.readTranslate && ' – und sobald du einen Satz sicher verstehst, übersetzt du ihn auch einmal ins Japanische'}.
      </p>

      {recent.length > 0 && (
        <>
          <h3 className="section-title">Zuletzt gelesen</h3>
          <ul className="sentence-list">
            {recent.map((c) => {
              const s = c.kind === 's' ? byId.get(c.ref) : undefined;
              if (c.kind === 's' && !s) return null;
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => navigate(c.kind === 's' ? `/lesen/satz/${c.ref}` : `/lesen/text/${c.ref}`)}>
                    <span className="sl-ja" lang="ja">
                      {s ? s.ja : 'Eigener Text'}
                    </span>
                    <StatusBadge card={c} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Alle Sätze

const MIN_OPTIONS = [1, 0.9, 0.8, 0.7, 0.5];

function Sentences({ examples }: { examples: ExampleSentence[] }) {
  const { known, includeUnlearned, setIncludeUnlearned } = useKnownSet();
  const cards = useReadingCards();
  const [min, setMin] = useState(() => getPref('readMin', 0.9));
  const [level, setLevel] = useState<Level | ''>(() => getPref('readLevel', ''));
  const [hideRead, setHideRead] = useState(() => getPref('readHideRead', true));
  const [limit, setLimit] = useState(50);

  const cardById = useMemo(() => new Map((cards ?? []).map((c) => [c.id, c])), [cards]);

  const matches = useMemo(() => {
    if (!known || !cards) return [];
    const kk = knownKanjiSet(known);
    return examples
      .map((s) => {
        const card = cardById.get(readingCardId('s', String(s.id), 'jp_de'));
        return { s, card, r: knownRatio(s.tokens, known) };
      })
      .filter((x) => x.r.total > 0 && x.r.ratio >= min - 1e-9)
      .filter((x) => !hideRead || readStatus(x.card) === 'neu')
      .map((x) => ({ ...x, d: difficultyOf(x.s.tokens, known, kk, x.card) }))
      .filter((x) => !level || x.d.level === level)
      .sort((a, b) => b.r.ratio - a.r.ratio || a.d.score - b.d.score || a.s.ja.length - b.s.ja.length);
  }, [examples, known, cards, cardById, min, level, hideRead]);

  useEffect(() => setSentenceOrder(matches.map((m) => m.s.id)), [matches]);

  const setAndStore = <T,>(key: string, set: (v: T) => void) => (v: T) => {
    set(v);
    setPref(key, v);
    setLimit(50);
  };

  return (
    <>
      <div className="row wrap reading-filter">
        <label>
          <span>Bekannte Wörter mind.</span>
          <select value={min} onChange={(e) => setAndStore('readMin', setMin)(Number(e.target.value))}>
            {MIN_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {Math.round(m * 100)} %
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Schwierigkeit</span>
          <select value={level} onChange={(e) => setAndStore('readLevel', setLevel)(e.target.value as Level | '')}>
            <option value="">alle</option>
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={hideRead} onChange={(e) => setAndStore('readHideRead', setHideRead)(e.target.checked)} />
          <span>schon gelesene ausblenden</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={includeUnlearned} onChange={(e) => setIncludeUnlearned(e.target.checked)} />
          <span>auch noch nicht gelernte Vokabeln zählen</span>
        </label>
      </div>
      <p className="muted small">{matches.length} passende Sätze</p>
      {matches.length === 0 && (
        <p className="muted">
          Keine passenden Sätze. Mit jeder gelernten Vokabel werden es mehr – oder den Mindestanteil senken, die
          Schwierigkeit auf „alle“ stellen bzw. gelesene Sätze wieder einblenden.
        </p>
      )}
      <ul className="sentence-list">
        {matches.slice(0, limit).map(({ s, r, d, card }) => (
          <li key={s.id}>
            <button type="button" onClick={() => navigate(`/lesen/satz/${s.id}`)}>
              <span className="sl-ja" lang="ja">
                {s.ja}
              </span>
              <span className="sl-meta">
                <StatusBadge card={card} />
                <LevelBadge level={d.level} />
                <span className={`sl-ratio ${r.ratio === 1 ? 'full' : ''}`}>{Math.round(r.ratio * 100)} %</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + 50)}>
          Mehr anzeigen
        </button>
      )}
      <p className="muted small credit">
        Sätze und Übersetzungen:{' '}
        <a href="https://tatoeba.org" target="_blank" rel="noreferrer">
          Tatoeba
        </a>{' '}
        (CC BY 2.0 FR) – die Autoren stehen beim jeweiligen Satz.
      </p>
    </>
  );
}

// ------------------------------------------------------------------ Eigene Texte

function Texts() {
  const { known } = useKnownSet();
  const cards = useReadingCards();
  const passages = useLiveQuery(async () => (await db.passages.toArray()).filter((p) => !p.deleted).sort((a, b) => b.created_at - a.created_at), []);
  const kk = useMemo(() => (known ? knownKanjiSet(known) : new Set<string>()), [known]);
  const cardById = useMemo(() => new Map((cards ?? []).map((c) => [c.id, c] as [string, ReadingCard])), [cards]);

  return (
    <>
      <div className="row wrap">
        <button type="button" className="primary" onClick={() => navigate('/lesen/neu')}>
          + Text einfügen
        </button>
        <button type="button" onClick={() => navigate('/lesen/prompt')}>
          Prompt für KI erzeugen
        </button>
      </div>
      <p className="muted small">
        Texte aus dem Kurs einfügen – oder mit dem Prompt von Claude bzw. einem anderen KI-Chat einen Text nur aus
        deinen Vokabeln schreiben lassen und hier einfügen. Bewertete Texte kommen unter „Heute“ zur Wiederholung.
      </p>
      {passages?.length === 0 && <p className="muted">Noch keine eigenen Texte.</p>}
      <ul className="sentence-list">
        {(passages ?? []).map((p) => {
          const r = known && p.tokens ? knownRatio(p.tokens, known) : null;
          const card = cardById.get(readingCardId('p', p.id, 'jp_de'));
          const d = known && p.tokens ? difficultyOf(p.tokens, known, kk, card) : null;
          return (
            <li key={p.id}>
              <button type="button" onClick={() => navigate(`/lesen/text/${p.id}`)}>
                <span className="sl-ja" lang="ja">
                  {p.title || p.text_ja.split('\n')[0].slice(0, 40)}
                  <small className="muted"> · {p.source === 'KI' ? 'KI-Text' : 'eigener Text'}</small>
                </span>
                <span className="sl-meta">
                  <StatusBadge card={card} />
                  {d && <LevelBadge level={d.level} />}
                  {r && <span className={`sl-ratio ${r.ratio === 1 ? 'full' : ''}`}>{Math.round(r.ratio * 100)} %</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
