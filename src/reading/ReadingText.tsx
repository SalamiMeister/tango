// Japanischer Text mit antippbaren Wörtern, Furigana und Wort-Pop-up
// (gemeinsam für Leseansicht, „Heute lesen“ und Übersetzungsaufgaben).

import { useEffect, useState } from 'react';
import { navigate } from '../router';
import type { DictEntry, Token, Word } from '../types';
import { furiganaSegments, isKnown } from './readingCore';
import { lookupExact, useDictInfo } from '../dict/dict';
import { entryToDraft, glossText, kataToHira } from '../dict/dictCore';
import { canSpeak, speakJapanese } from '../lib/speech';
import { getPref, setPref } from '../lib/localPrefs';
import { useQuickAdd } from '../components/quickAddContext';

/** Furigana ein/aus (wird pro Gerät gemerkt). */
export function useFurigana(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => getPref('furigana', true));
  return [
    on,
    (v: boolean) => {
      setPref('furigana', v);
      setOn(v);
    },
  ];
}

export function FuriganaToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" className={`toggle ${on ? 'on' : ''}`} onClick={() => set(!on)} aria-pressed={on} title="Furigana ein/aus">
      <span lang="ja">ふ</span> Furigana
    </button>
  );
}

interface Props {
  tokens: Token[];
  known: Set<string>;
  words: Word[];
  furigana: boolean;
  /** Übersetzen DE→JP: Wort in deiner Antwort getroffen (true) / fehlt (false) */
  hits?: (boolean | null)[];
}

export function ReadingText({ tokens, known, words, furigana, hits }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  // Neuer Text → Auswahl zurücksetzen
  useEffect(() => setSelected(null), [tokens]);

  return (
    <>
      <div className={`reading-text ${furigana ? 'with-furigana' : ''}`} lang="ja">
        {tokens.map((t, i) => {
          if (t[0] === '\n') return <br key={i} />;
          if (t[3] !== 1) {
            return (
              <span key={i} className="tok-plain">
                <TokenText t={t} furigana={furigana} />
              </span>
            );
          }
          const hit = hits?.[i];
          const cls = hits ? (hit ? 'hit' : 'miss') : isKnown(t, known) ? 'known' : 'unknown';
          return (
            <button key={i} type="button" className={`tok ${cls} ${selected === i ? 'sel' : ''}`} onClick={() => setSelected(i)}>
              <TokenText t={t} furigana={furigana} />
            </button>
          );
        })}
      </div>
      {selected !== null && tokens[selected] && (
        <TokenPopup token={tokens[selected]} words={words} known={isKnown(tokens[selected], known)} onClose={() => setSelected(null)} />
      )}
    </>
  );
}

function TokenText({ t, furigana }: { t: Token; furigana: boolean }) {
  if (!furigana || !t[2]) return <>{t[0]}</>;
  return (
    <>
      {furiganaSegments(t[0], t[2]).map((seg, i) =>
        seg.rt ? (
          <ruby key={i}>
            {seg.text}
            <rt>{seg.rt}</rt>
          </ruby>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  );
}

/** Pop-up zu einem Wort: eigene Vokabel oder Wörterbuch-Einträge, „Als Vokabel übernehmen“. */
function TokenPopup({ token, words, known, onClose }: { token: Token; words: Word[]; known: boolean; onClose: () => void }) {
  const openQuickAdd = useQuickAdd();
  const dictInfo = useDictInfo();
  const [entries, setEntries] = useState<DictEntry[] | null>(null);
  const [surface, base, reading] = token;

  const own = words.find(
    (w) => !w.deleted && (w.kanji === base || w.kana === base || kataToHira(w.kana) === kataToHira(base) || w.kanji === surface),
  );

  useEffect(() => {
    setEntries(null);
    lookupExact(base, surface).then((e) => setEntries(e.slice(0, 3)));
  }, [base, surface]);

  // Lesung der Grundform: aus dem Wörterbuch, sonst aus dem Text (nur wenn Grundform = Textform)
  const baseReading = entries?.[0]?.kana ?? (surface === base ? reading || base : '');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="popup-backdrop" onClick={onClose}>
      <div className="popup" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Wort ${base}`}>
        <div className="popup-head">
          <div lang="ja">
            <span className="popup-word">{base}</span>
            {baseReading && baseReading !== base && <span className="popup-reading"> {baseReading}</span>}
            {surface !== base && <div className="muted small">im Text: {surface}</div>}
          </div>
          {canSpeak() && (
            <button type="button" className="icon" onClick={() => speakJapanese(baseReading || base)} aria-label="Vorlesen">
              🔊
            </button>
          )}
          <button type="button" className="icon" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>

        {own && (
          <div className="popup-own">
            <b>{known ? '✓ Deine Vokabel' : 'Deine Vokabel (noch nicht gelernt)'}:</b> {own.meaning_de.join(', ')}
            <button type="button" className="link" onClick={() => navigate(`/vokabeln/${own.id}`)}>
              öffnen
            </button>
          </div>
        )}

        {entries === null ? (
          <p className="muted small">Suche …</p>
        ) : entries.length > 0 ? (
          <ul className="popup-entries">
            {entries.map((e) => (
              <li key={e.id}>
                <div>
                  <span lang="ja">{e.flags & 2 || !e.kanji[0] ? e.kana : `${e.kanji[0]}（${e.kana}）`}</span>
                  <div className="small">{glossText(e, 4)}</div>
                </div>
                {!own && (
                  <button type="button" onClick={() => openQuickAdd(entryToDraft(e))}>
                    Übernehmen
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">
            {dictInfo?.core || dictInfo?.full ? 'Nicht im Wörterbuch.' : 'Wörterbuch nicht geladen (Mehr → Wörterbuch).'}
          </p>
        )}

        {!own && (entries?.length ?? 0) === 0 && (
          <button
            type="button"
            className="primary"
            onClick={() => openQuickAdd({ kana: baseReading || undefined, kanji: /\p{Script=Han}/u.test(base) ? base : undefined })}
          >
            Als Vokabel übernehmen
          </button>
        )}
        <p className="dict-credit">
          Wörterbuch:{' '}
          <a href="https://www.wadoku.de" target="_blank" rel="noreferrer">
            www.wadoku.de
          </a>{' '}
          · JMdict (EDRDG)
        </p>
      </div>
    </div>
  );
}
