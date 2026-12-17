// „Heute lesen“: fällige Sätze/Texte und ein paar neue, passend zu deinem Wortschatz.
// Zwei Aufgaben: Lesen (JP → DE, verstehen) und Übersetzen (DE → JP, selbst schreiben).
// Bewertung wie bei den Karteikarten → FSRS plant die nächste Wiederholung.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db';
import { navigate, type Route } from '../router';
import type { Grade, ReadingCard, Token, Word } from '../types';
import { loadExamples, type ExampleSentence } from '../reading/tatoeba';
import { buildKnownSet } from '../reading/readingCore';
import { compareTranslation, difficultyOf, knownKanjiSet, readingQueueParts } from '../reading/readingQueue';
import { FuriganaToggle, ReadingText, useFurigana } from '../reading/ReadingText';
import { LevelBadge, ReadingGrades, TatoebaCredit } from '../reading/ReadingParts';
import { buildSessionQueue, LEARN_AHEAD_MS } from '../lib/session';
import { rateReview } from '../lib/fsrs';
import { getPref } from '../lib/localPrefs';
import { loadSettings, saveReadingCard } from '../repo';
import { useKeys } from '../learn/useKeys';
import { KanaInput } from '../components/KanaInput';
import { canSpeak, speakJapanese } from '../lib/speech';
import { requestSync } from '../sync/syncManager';

const SESSION_SIZE = 20;

/** Inhalt einer Lesekarte: Satz oder eigener Text */
interface Content {
  ja: string;
  de?: string;
  tokens: Token[];
  credit?: ExampleSentence;
  title?: string;
}

/** Lädt alles Nötige und stellt die Tagesauswahl zusammen. */
async function loadParts(extraNew: number) {
  const [settings, examples, allWords, reviews, cards, passages] = await Promise.all([
    loadSettings(),
    loadExamples(),
    db.words.toArray(),
    db.reviews.toArray(),
    db.reading.toArray(),
    db.passages.toArray(),
  ]);
  const words = allWords.filter((w) => !w.deleted);
  const known = buildKnownSet(words, reviews, getPref('readIncludeUnlearned', false));
  const livePassages = passages.filter((p) => !p.deleted);
  const parts = readingQueueParts({
    cards,
    sentences: examples,
    passageIds: new Set(livePassages.map((p) => p.id)),
    known,
    newPerDay: settings.readNewPerDay,
    translate: settings.readTranslate,
    now: Date.now(),
    extraNew,
  });
  return { settings, examples, words, known, livePassages, parts };
}

export function ReadingSession({ route }: { route: Route }) {
  const extraNew = Number(route.query.get('extraNeu')) || 0;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [queue, setQueue] = useState<ReadingCard[]>([]);
  const [done, setDone] = useState(0);
  const [heldBack, setHeldBack] = useState(0);
  /** Nach der Runde: was ist (ohne Zusatz-Neue) noch offen? */
  const [left, setLeft] = useState(0);
  const [newPerDay, setNewPerDay] = useState(5);
  const [contents, setContents] = useState<Map<string, Content>>(new Map());
  const [known, setKnown] = useState<Set<string>>(new Set());
  const [words, setWords] = useState<Word[]>([]);
  const [cardKey, setCardKey] = useState(0);
  const busy = useRef(false);

  const restart = useCallback(async () => {
    setLoading(true);
    try {
      const { settings, examples, words: liveWords, known: knownSet, livePassages, parts } = await loadParts(extraNew);
      const q = buildSessionQueue(parts, SESSION_SIZE);
      // Inhalte nur für die Karten der Einheit nachschlagen
      const byId = new Map(examples.map((s) => [String(s.id), s]));
      const map = new Map<string, Content>();
      for (const c of q) {
        if (c.kind === 's') {
          const s = byId.get(c.ref);
          if (s) map.set(c.ref, { ja: s.ja, de: s.de, tokens: s.tokens, credit: s });
        } else {
          const p = livePassages.find((x) => x.id === c.ref);
          if (p) map.set(c.ref, { ja: p.text_ja, de: p.translation, tokens: p.tokens ?? [], title: p.title });
        }
      }
      setContents(map);
      setKnown(knownSet);
      setWords(liveWords);
      setQueue(q.filter((c) => map.has(c.ref)));
      setHeldBack(parts.heldBack);
      setLeft(0);
      setNewPerDay(settings.readNewPerDay);
      setDone(0);
      setCardKey((k) => k + 1);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  }, [extraNew]);

  useEffect(() => {
    restart();
  }, [restart]);

  const current = queue[0];

  async function rate(g: Grade) {
    if (!current || busy.current) return;
    busy.current = true;
    try {
      const now = Date.now();
      const updated = rateReview(current, g, now);
      await saveReadingCard(updated);
      let rest = queue.slice(1);
      // Gleich wieder fällig (nicht verstanden)? → in dieser Einheit etwas später nochmal
      if (updated.due - now <= LEARN_AHEAD_MS) {
        const pos = Math.min(rest.length, 2 + Math.floor(Math.random() * 2));
        rest = [...rest.slice(0, pos), updated, ...rest.slice(pos)];
      }
      setQueue(rest);
      setDone((d) => d + 1);
      setCardKey((k) => k + 1);
      if (rest.length === 0) {
        requestSync('session');
        loadParts(0).then(({ parts }) => {
          setLeft(parts.due.length + parts.fresh.length);
          setHeldBack(parts.heldBack);
        });
      }
    } finally {
      busy.current = false;
    }
  }

  function continueRegular() {
    if (extraNew) navigate('/lesen/heute');
    else restart();
  }

  function moreNew() {
    if (extraNew) restart();
    else navigate(`/lesen/heute?extraNeu=${newPerDay}`);
  }

  if (loading) return <div className="page">Lade …</div>;
  if (error) {
    return (
      <div className="page center">
        <p className="error">{error}</p>
        <button type="button" onClick={() => navigate('/lesen')}>
          Zur Übersicht
        </button>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="page center">
        <h2>{done > 0 ? 'Geschafft! 🎉' : 'Heute nichts mehr zu lesen 🎉'}</h2>
        {done > 0 && <p>{done} Sätze bewertet.</p>}
        {left === 0 && heldBack > 0 && <p className="muted">Dein Tagesziel ist erreicht – es warten aber noch passende neue Sätze.</p>}
        <div className="bottom-actions">
          {left > 0 && (
            <button type="button" className="primary big" onClick={continueRegular}>
              Weiter lesen ({left})
            </button>
          )}
          {left === 0 && heldBack > 0 && (
            <button type="button" className="primary big" onClick={moreNew}>
              {Math.min(newPerDay, heldBack)} weitere neue Sätze
            </button>
          )}
          <button type="button" className="big" onClick={() => navigate('/lesen?tab=alle')}>
            Alle Sätze ansehen
          </button>
          <button type="button" className="big" onClick={() => navigate('/lesen')}>
            Fertig
          </button>
        </div>
      </div>
    );
  }

  const content = contents.get(current.ref)!;
  const total = done + queue.length;

  return (
    <div className="page learn reading-session">
      <div className="learn-top">
        <button type="button" className="icon" onClick={() => navigate('/lesen')} aria-label="Beenden">
          ✕
        </button>
        <div className="progress">
          <div style={{ width: `${(done / Math.max(1, total)) * 100}%` }} />
        </div>
        <span className="muted small">
          Lesen · {done}/{total}
        </span>
      </div>
      <ReadingTask key={cardKey} card={current} content={content} known={known} words={words} onRate={rate} />
    </div>
  );
}

interface TaskProps {
  card: ReadingCard;
  content: Content;
  known: Set<string>;
  words: Word[];
  onRate: (g: Grade) => void;
}

function ReadingTask({ card, content, known, words, onRate }: TaskProps) {
  const [revealed, setRevealed] = useState(false);
  const [answer, setAnswer] = useState('');
  const [furigana, setFurigana] = useFurigana();
  const knownKanji = useMemo(() => knownKanjiSet(known), [known]);
  const level = difficultyOf(content.tokens, known, knownKanji, card).level;
  const translate = card.direction === 'de_jp';
  const cmp = useMemo(
    () => (translate && revealed ? compareTranslation(answer, content.tokens) : null),
    [translate, revealed, answer, content.tokens],
  );

  useKeys((e) => {
    if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      setRevealed(true);
    } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      onRate(Number(e.key) as Grade);
    }
  });

  return (
    <>
      <div className="flashcard flipped reading-card">
        <div className="card-tags">
          <span>{translate ? 'Übersetzen · DE → JP' : 'Lesen · JP → DE'}</span>
          {card.state === 0 && <span className="badge-new">neu</span>}
          <LevelBadge level={level} />
          {content.title && <span>{content.title}</span>}
          <span className="grow" />
          {(!translate || revealed) && <FuriganaToggle on={furigana} set={setFurigana} />}
          {(!translate || revealed) && canSpeak() && (
            <button type="button" className="icon" onClick={() => speakJapanese(content.ja)} aria-label="Vorlesen">
              🔊
            </button>
          )}
        </div>

        {translate ? (
          <>
            <div className="meaning big">{content.de}</div>
            {!revealed ? (
              <KanaInput
                className="translate-input"
                value={answer}
                onChange={setAnswer}
                placeholder="Auf Japanisch (Romaji wird zu Kana) …"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setRevealed(true);
                  }
                }}
              />
            ) : (
              <div className="answer">
                <hr />
                {answer.trim() && (
                  <p className="your-answer" lang="ja">
                    <span className="muted small">Deine Antwort: </span>
                    {answer}
                  </p>
                )}
                <ReadingText tokens={content.tokens} known={known} words={words} furigana={furigana} hits={cmp?.hits} />
                {cmp && cmp.total > 0 && (
                  <p className="muted small">
                    <span className="tok hit sample">grün</span> = in deiner Antwort · {cmp.found} von {cmp.total} Wörtern
                    getroffen. Andere Formulierungen können genauso richtig sein – bewerte selbst.
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <ReadingText tokens={content.tokens} known={known} words={words} furigana={furigana} />
            {!revealed ? (
              <textarea
                className="translate-input"
                rows={2}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Deine Übersetzung (optional) …"
              />
            ) : (
              <div className="answer">
                <hr />
                {answer.trim() && (
                  <p className="your-answer">
                    <span className="muted small">Deine Übersetzung: </span>
                    {answer}
                  </p>
                )}
                <div className="meaning">{content.de || <span className="muted">Keine Übersetzung hinterlegt.</span>}</div>
              </div>
            )}
          </>
        )}
        {content.credit && revealed && <TatoebaCredit s={content.credit} />}
      </div>

      <div className="bottom-actions">
        {!revealed ? (
          <button type="button" className="primary big" onClick={() => setRevealed(true)}>
            Lösung zeigen
          </button>
        ) : (
          <ReadingGrades card={card} direction={card.direction} onRate={onRate} />
        )}
      </div>
    </>
  );
}
