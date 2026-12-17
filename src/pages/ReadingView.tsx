// Leseansicht: Wort antippen → Lesung und Bedeutung, unbekanntes Wort mit einem Tipp übernehmen.
// Furigana ein/aus, Vorlesen, Übersetzung erst auf Tipp. Unten: „Wie gut verstanden?“ –
// die Bewertung fließt in den Lesefortschritt (FSRS) ein.

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { navigate } from '../router';
import type { Grade, Token } from '../types';
import { knownRatio } from '../reading/readingCore';
import { loadExamples, type ExampleSentence } from '../reading/tatoeba';
import { nextSentenceId } from '../reading/sentenceOrder';
import { useKnownSet } from '../reading/useKnown';
import { canSpeak, speakJapanese } from '../lib/speech';
import { useToast } from '../components/Toast';
import { saveReadingCard, softDeletePassage } from '../repo';
import { FuriganaToggle, ReadingText, useFurigana } from '../reading/ReadingText';
import { LevelBadge, ReadingGrades, StatusBadge, TatoebaCredit, useReadingCards } from '../reading/ReadingParts';
import { difficultyOf, knownKanjiSet, READ_GRADE_LABELS } from '../reading/readingQueue';
import { formatInterval, newReadingCard, rateReview, readingCardId } from '../lib/fsrs';

interface Shown {
  ja: string;
  tokens: Token[];
  translation?: string;
  credit?: ExampleSentence;
  source?: string;
}

export function ReadingView({ kind, id }: { kind: 'satz' | 'text'; id: string }) {
  const toast = useToast();
  const { known, words } = useKnownSet();
  const [furigana, setFurigana] = useFurigana();
  const [showTranslation, setShowTranslation] = useState(false);
  const [sentence, setSentence] = useState<ExampleSentence | null | undefined>(undefined);
  const passage = useLiveQuery(() => (kind === 'text' ? db.passages.get(id) : undefined), [kind, id]);
  const cards = useReadingCards();
  const cardKind = kind === 'satz' ? 's' : 'p';
  const card = cards?.find((c) => c.id === readingCardId(cardKind, id, 'jp_de'));

  useEffect(() => {
    setShowTranslation(false);
    if (kind !== 'satz') return;
    loadExamples()
      .then((all) => setSentence(all.find((s) => s.id === Number(id)) ?? null))
      .catch(() => setSentence(null));
  }, [kind, id]);

  const shown: Shown | null | undefined = useMemo(() => {
    if (kind === 'satz') {
      if (sentence === undefined) return undefined;
      return sentence && { ja: sentence.ja, tokens: sentence.tokens, translation: sentence.de, credit: sentence };
    }
    if (passage === undefined) return undefined;
    if (!passage || passage.deleted) return null;
    return { ja: passage.text_ja, tokens: passage.tokens ?? [], translation: passage.translation, source: passage.source };
  }, [kind, sentence, passage]);

  const knownKanji = useMemo(() => (known ? knownKanjiSet(known) : new Set<string>()), [known]);

  if (shown === undefined || !known || !cards) return <div className="page">Lade …</div>;
  if (shown === null) {
    return (
      <div className="page">
        <p>Text nicht gefunden.</p>
        <button type="button" onClick={() => navigate('/lesen')}>
          Zur Übersicht
        </button>
      </div>
    );
  }

  const ratio = knownRatio(shown.tokens, known);
  const level = difficultyOf(shown.tokens, known, knownKanji, card).level;
  const next = kind === 'satz' ? nextSentenceId(Number(id)) : undefined;
  const back = kind === 'satz' ? '/lesen?tab=alle' : '/lesen?tab=texte';

  async function rate(g: Grade) {
    const now = Date.now();
    const updated = rateReview(card ?? newReadingCard(cardKind, id, 'jp_de', now), g, now);
    await saveReadingCard(updated);
    toast(`${READ_GRADE_LABELS.jp_de[g]} – wieder in ${formatInterval(updated.due - now)}`, { duration: 2500 });
    if (next !== undefined) navigate(`/lesen/satz/${next}`);
    else navigate(back);
  }

  return (
    <div className="page reading">
      <div className="page-head">
        <button type="button" className="icon" onClick={() => navigate(back)} aria-label="Zurück">
          ←
        </button>
        <span className="muted small grow">
          {ratio.known} von {ratio.total} Wörtern bekannt ({Math.round(ratio.ratio * 100)} %) <LevelBadge level={level} />{' '}
          <StatusBadge card={card} />
        </span>
        <FuriganaToggle on={furigana} set={setFurigana} />
        {canSpeak() && (
          <button type="button" className="icon" onClick={() => speakJapanese(shown.ja)} aria-label="Vorlesen" title="Vorlesen">
            🔊
          </button>
        )}
      </div>

      <ReadingText tokens={shown.tokens} known={known} words={words ?? []} furigana={furigana} />
      <p className="muted small legend">
        <span className="tok unknown sample">unterstrichen</span> = noch nicht gelernt · Wort antippen für Bedeutung
      </p>

      {shown.translation ? (
        showTranslation ? (
          <div className="card translation">{shown.translation}</div>
        ) : (
          <button type="button" className="big" onClick={() => setShowTranslation(true)}>
            Übersetzung zeigen
          </button>
        )
      ) : (
        <p className="muted small">Keine Übersetzung hinterlegt.</p>
      )}

      {shown.credit && <TatoebaCredit s={shown.credit} />}

      <div className="bottom-actions">
        <p className="muted small center-text">
          Wie gut hast du es verstanden?
          {card && card.state !== 0 && ` Nächste Wiederholung: ${card.due <= Date.now() ? 'jetzt' : `in ${formatInterval(card.due - Date.now())}`}.`}
        </p>
        <ReadingGrades card={card ?? newReadingCard(cardKind, id, 'jp_de', Date.now())} direction="jp_de" onRate={rate} />
        <div className="row">
          {kind === 'satz' && next !== undefined && (
            <button type="button" className="grow" onClick={() => navigate(`/lesen/satz/${next}`)}>
              Überspringen
            </button>
          )}
          {kind === 'text' && (
            <button
              type="button"
              className="danger"
              onClick={async () => {
                const undo = await softDeletePassage(id);
                toast('Text gelöscht', { undo });
                navigate('/lesen?tab=texte');
              }}
            >
              Text löschen
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
