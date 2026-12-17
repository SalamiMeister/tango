// Das Sakura-Bäumchen auf der Startseite: wächst mit gelernten Wörtern, blüht mit sicheren.
// Antippen zeigt, wie es funktioniert.

import { useMemo, useState } from 'react';
import type { Review, Word } from '../types';
import { STATE } from '../lib/fsrs';
import { startOfDay, wordStatus } from '../lib/session';
import { stageOf, treeView, viewBoxFor } from '../lib/tree';
import { useReadingCards } from '../reading/ReadingParts';

export function treeCounts(words: Word[], reviews: Review[]): { learned: number; sicher: number } {
  const byWord = new Map<string, Review[]>();
  for (const r of reviews) if (!r.deleted) byWord.set(r.word_id, [...(byWord.get(r.word_id) ?? []), r]);
  let learned = 0;
  let sicher = 0;
  for (const w of words) {
    if (w.deleted) continue;
    const rs = byWord.get(w.id) ?? [];
    if (!rs.some((r) => r.state !== STATE.New)) continue;
    learned++;
    if (wordStatus(rs) === 'sicher') sicher++;
  }
  return { learned, sicher };
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

export function SakuraTree({ words, reviews }: { words: Word[]; reviews: Review[] }) {
  const reading = useReadingCards();
  const [info, setInfo] = useState(false);
  const real = useMemo(() => treeCounts(words, reviews), [words, reviews]);
  // Nur beim Entwickeln: #/?baum=300:120 zeigt den Baum mit 300 gelernten, 120 sicheren Wörtern
  const preview = import.meta.env.DEV ? new URLSearchParams(location.hash.split('?')[1]).get('baum') : null;
  const { learned, sicher } = preview
    ? { learned: Number(preview.split(':')[0]) || 0, sicher: Number(preview.split(':')[1]) || 0 }
    : real;
  const view = useMemo(() => treeView(learned, sicher), [learned, sicher]);
  const box = useMemo(() => viewBoxFor(view.shape), [view]);
  // Blüten passend zum Bildausschnitt: bei kleinen (herangezoomten) Bäumen kleiner, bei großen größer
  const fs = Math.min(1.7, Math.max(0.55, box.w / 210));
  const stage = stageOf(learned);

  const today = startOfDay(Date.now());
  const watered = [...reviews, ...(reading ?? [])].some((r) => r.history.some((h) => h.t >= today));
  const young = learned < 30;

  return (
    <button type="button" className="sakura" onClick={() => setInfo((x) => !x)} aria-expanded={info}>
      <svg viewBox={learned === 0 ? '95 135 110 60' : `${box.x.toFixed(1)} ${box.y.toFixed(1)} ${box.w.toFixed(1)} ${box.h.toFixed(1)}`} role="img" aria-label={`${stage.name}: ${learned} Wörter gelernt, ${sicher} sicher`}>
        <defs>
          {/* Farben direkt hier (nicht per CSS): wiederverwendete Teile (<use>) erben keine Klassen-Stile */}
          <g id="blossom">
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse key={a} cx="0" cy="-2.1" rx="1.5" ry="2.2" transform={`rotate(${a})`} fill="#f6c3d2" stroke="#e8a0b6" strokeWidth="0.25" />
            ))}
            <circle r="0.9" fill="#d9637f" />
          </g>
        </defs>

        <ellipse cx="150" cy="188" rx={learned === 0 ? 28 : 40 + 40 * Math.min(1, learned / 300)} ry="6" className="ground" />

        {learned === 0 ? (
          <ellipse cx="150" cy="183" rx="4" ry="2.6" className="seed" />
        ) : (
          <>
            <g className={young ? 'branches young' : 'branches'}>
              {view.shape.branches.map((b, i) => (
                <line key={i} x1={b.x1} y1={b.y1} x2={b.x2} y2={b.y2} strokeWidth={b.width} />
              ))}
            </g>
            <g>
              {view.shape.spots.slice(0, view.flowers).map((s, i) =>
                i < view.blossoms ? (
                  <use key={i} href="#blossom" transform={`translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) rotate(${s.rot.toFixed(0)}) scale(${fs.toFixed(2)})`} />
                ) : (
                  <circle key={i} cx={s.x.toFixed(1)} cy={s.y.toFixed(1)} r={(1.4 * fs).toFixed(2)} className="bud" />
                ),
              )}
            </g>
            {/* Heute geübt: ein paar Blütenblätter segeln herab */}
            {watered && view.blossoms > 0 && (
              <g className="falling">
                {[0, 1, 2].map((i) => (
                  <g key={i} transform={`translate(${(box.x + box.w * (0.38 + i * 0.12)).toFixed(1)} ${(box.y + box.h * (0.25 + (i % 2) * 0.08)).toFixed(1)}) scale(${fs.toFixed(2)})`}>
                    <use href="#blossom" className={`fall f${i}`} />
                  </g>
                ))}
              </g>
            )}
          </>
        )}
      </svg>

      <div className="sakura-caption">
        <b>{stage.name}</b>
        <span className="muted">
          {learned === 0
            ? 'Lerne dein erstes Wort, dann keimt es.'
            : `${plural(learned, 'Wort', 'Wörter')} gelernt · ${plural(sicher, 'blüht', 'blühen')}`}
        </span>
        <span className={watered ? 'watered' : 'muted'}>{watered ? '💧 Heute gegossen' : 'Heute noch nicht gegossen – 5 Karten reichen'}</span>
      </div>

      {info && (
        <div className="sakura-info small">
          <p>
            Jedes Wort, das du lernst, lässt eine <b>Knospe</b> wachsen. Sitzt ein Wort sicher (mind. 3 Wochen bis zur
            nächsten Wiederholung), wird daraus eine <b>Blüte</b>.
          </p>
          <p>
            Neue Vokabeln in der Liste ändern nichts – erst wenn du sie lernst, wächst der Baum. Vergisst du ein Wort,
            wird die Blüte wieder zur Knospe. Durch Pausen schrumpft der Baum nie.
          </p>
          {stage.next !== undefined && (
            <p className="muted">
              Nächste Stufe „{stageOf(stage.next).name}“ bei {stage.next.toLocaleString('de-DE')} gelernten Wörtern
              (noch {(stage.next - learned).toLocaleString('de-DE')}).
            </p>
          )}
        </div>
      )}
    </button>
  );
}
