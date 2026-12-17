// 60-Sekunden-Sprint: so viele Auswahl-Fragen wie möglich. Richtige in Folge geben Bonus.
// Reine Abwechslung – kein Einfluss auf die Lernplanung (FSRS).

import { useEffect, useRef, useState } from 'react';
import { db } from '../db';
import type { Word } from '../types';
import { meaningLabel, pickDistractors, shuffle } from '../lib/choices';
import { STATE } from '../lib/fsrs';
import { getPref, setPref } from '../lib/localPrefs';
import { navigate } from '../router';
import { useKeys } from './useKeys';
import { JapaneseText } from './WordReveal';

const DURATION_MS = 60_000;
/** Nach falscher Antwort so lange die Lösung zeigen */
const WRONG_PAUSE_MS = 900;
/** Nach richtiger Antwort kurz grün aufleuchten */
const RIGHT_PAUSE_MS = 250;

/** Bonus: ab 5 richtigen in Folge doppelte, ab 10 dreifache Punkte. */
export function multiplier(combo: number): number {
  return Math.min(3, 1 + Math.floor(combo / 5));
}

interface Question {
  word: Word;
  /** jp = japanisches Wort wird gezeigt, deutsche Antworten */
  ask: 'jp' | 'de';
  options: Word[];
}

function makeQuestion(pool: Word[], recent: string[]): Question {
  const candidates = pool.filter((w) => !recent.includes(w.id));
  const list = candidates.length ? candidates : pool;
  const word = list[Math.floor(Math.random() * list.length)];
  return { word, ask: Math.random() < 0.5 ? 'jp' : 'de', options: shuffle([word, ...pickDistractors(word, pool, 3)]) };
}

/** Bevorzugt schon gelernte Wörter (macht mehr Spaß und festigt), sonst alle aktiven. */
async function loadPool(): Promise<Word[]> {
  const words = (await db.words.toArray()).filter((w) => !w.deleted && w.active);
  const reviews = (await db.reviews.toArray()).filter((r) => !r.deleted);
  const seen = new Set(reviews.filter((r) => r.state !== STATE.New).map((r) => r.word_id));
  const known = words.filter((w) => seen.has(w.id));
  return known.length >= 8 ? known : words;
}

type Phase = 'start' | 'play' | 'done';

export function SprintGame() {
  const [pool, setPool] = useState<Word[] | null>(null);
  const [phase, setPhase] = useState<Phase>('start');
  const [q, setQ] = useState<Question | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [right, setRight] = useState(0);
  const [missed, setMissed] = useState<Word[]>([]);
  const [endsAt, setEndsAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [best, setBest] = useState<number>(() => getPref<number>('sprintBest', 0));
  const [newRecord, setNewRecord] = useState(false);
  const recent = useRef<string[]>([]);
  const shownAt = useRef(0);

  useEffect(() => {
    loadPool().then(setPool);
  }, []);

  // Uhr
  useEffect(() => {
    if (phase !== 'play') return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [phase]);

  // Zeit abgelaufen → Ergebnis
  useEffect(() => {
    if (phase === 'play' && now >= endsAt) {
      setPhase('done');
      if (score > best) {
        setBest(score);
        setPref('sprintBest', score);
        setNewRecord(true);
      }
    }
  }, [now, phase, endsAt, score, best]);

  function nextQuestion(p: Word[]) {
    const nq = makeQuestion(p, recent.current);
    recent.current = [nq.word.id, ...recent.current].slice(0, Math.min(6, p.length - 1));
    setQ(nq);
    setPicked(null);
    shownAt.current = Date.now();
  }

  function start() {
    if (!pool) return;
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setRight(0);
    setMissed([]);
    setNewRecord(false);
    recent.current = [];
    const t = Date.now();
    setEndsAt(t + DURATION_MS);
    setNow(t);
    setPhase('play');
    nextQuestion(pool);
  }

  function choose(w: Word) {
    if (!q || !pool || picked || phase !== 'play' || Date.now() - shownAt.current < 150) return;
    setPicked(w.id);
    if (w.id === q.word.id) {
      setScore((s) => s + multiplier(combo));
      setCombo((c) => c + 1);
      setBestCombo((b) => Math.max(b, combo + 1));
      setRight((r) => r + 1);
      setTimeout(() => nextQuestion(pool), RIGHT_PAUSE_MS);
    } else {
      setCombo(0);
      setMissed((m) => (m.some((x) => x.id === q.word.id) ? m : [...m, q.word]));
      setTimeout(() => nextQuestion(pool), WRONG_PAUSE_MS);
    }
  }

  useKeys((e) => {
    if (phase === 'play' && q) {
      const n = Number(e.key);
      if (n >= 1 && n <= q.options.length) {
        e.preventDefault();
        choose(q.options[n - 1]);
      }
    } else if (phase !== 'play' && e.key === 'Enter') {
      e.preventDefault();
      start();
    } else if (e.key === 'Escape') navigate('/');
  });

  if (!pool) return <div className="page">Lade …</div>;
  if (pool.length < 4) {
    return (
      <div className="page center">
        <h2>Zu wenige Vokabeln</h2>
        <p className="muted">Für den Sprint braucht es mindestens 4 aktive Vokabeln.</p>
        <div className="bottom-actions">
          <button type="button" className="big" onClick={() => navigate('/')}>
            Zum Start
          </button>
        </div>
      </div>
    );
  }

  const top = (
    <div className="learn-top">
      <button type="button" className="icon" onClick={() => navigate('/')} aria-label="Beenden">
        ✕
      </button>
      <b className="grow">Sprint</b>
      {phase === 'play' && <span className="timer">{Math.max(0, Math.ceil((endsAt - now) / 1000))} s</span>}
    </div>
  );

  if (phase === 'start') {
    return (
      <div className="page learn">
        {top}
        <div className="center sprint-intro">
          <div className="sprint-icon">⚡</div>
          <h2>60-Sekunden-Sprint</h2>
          <p>So viele Fragen wie möglich in einer Minute.</p>
          <p className="muted small">
            5 richtige in Folge = doppelte Punkte, 10 in Folge = dreifache.
            <br />
            Ohne Wertung – deine Lernplanung bleibt, wie sie ist.
          </p>
          {best > 0 && <p className="muted">Dein Rekord: {best} Punkte</p>}
          <div className="bottom-actions">
            <button type="button" className="primary big" onClick={start}>
              Los! (Enter)
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'done') {
    return (
      <div className="page learn">
        {top}
        <div className="center sprint-result">
          <h2>{newRecord ? 'Neuer Rekord! 🎉' : 'Zeit um! ⏱'}</h2>
          <div className="sprint-score">{score}</div>
          <p className="muted">{score === 1 ? 'Punkt' : 'Punkte'}</p>
          <p>
            {right} richtig · {missed.length} daneben · beste Kette {bestCombo}
          </p>
          {!newRecord && best > 0 && <p className="muted small">Rekord: {best} Punkte</p>}
          {missed.length > 0 && (
            <div className="card sprint-missed">
              <p className="muted small">Die hier kurz anschauen:</p>
              <ul>
                {missed.map((w) => (
                  <li key={w.id}>
                    <span lang="ja">{w.kanji ?? w.kana}</span>
                    {w.kanji && <small lang="ja"> {w.kana}</small>} – {meaningLabel(w)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="bottom-actions">
            <button type="button" className="primary big" onClick={start}>
              Nochmal (Enter)
            </button>
            <button type="button" className="big" onClick={() => navigate('/')}>
              Fertig
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!q) return null;
  const left = Math.max(0, endsAt - now) / DURATION_MS;
  const mult = multiplier(combo);
  const showJp = q.ask === 'de';

  return (
    <div className="page learn sprint">
      {top}
      <div className="sprint-bar">
        <div style={{ width: `${left * 100}%` }} className={left < 0.17 ? 'low' : ''} />
      </div>
      <div className="sprint-status">
        <span>
          <b>{score}</b> {score === 1 ? 'Punkt' : 'Punkte'}
        </span>
        <span className={`sprint-combo m${mult}`}>
          {combo > 0 ? `${combo}er-Kette` : ''} {mult > 1 && <b>×{mult}</b>}
        </span>
      </div>

      <div className="flashcard flipped quiz sprint-card">
        {q.ask === 'jp' ? (
          <JapaneseText word={q.word} big />
        ) : (
          <div className="meaning big">{meaningLabel(q.word)}</div>
        )}
      </div>

      <div className="bottom-actions">
        <div className={`choices ${showJp ? 'jp-options' : ''}`}>
          {q.options.map((o, i) => {
            const state = !picked ? '' : o.id === q.word.id ? 'right' : o.id === picked ? 'wrong' : 'dim';
            return (
              <button key={o.id} type="button" className={`choice ${state}`} onClick={() => choose(o)} disabled={!!picked}>
                <span className="choice-key">{i + 1}</span>
                {showJp ? (
                  <span lang="ja">
                    {o.kanji ?? o.kana}
                    {o.kanji && <small> {o.kana}</small>}
                  </span>
                ) : (
                  <span>{meaningLabel(o)}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
