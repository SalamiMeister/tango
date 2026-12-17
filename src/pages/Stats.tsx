// Statistik: Lerntage, Fortschritt (neu / lernt / sicher), Trefferquote, Vorschau.

import { useMemo } from 'react';
import { useReviews, useWords } from '../hooks';
import { navigate } from '../router';
import { problemWordIds } from '../lib/session';
import type { Milestone } from '../lib/milestones';
import { useReadingCards } from '../reading/ReadingParts';
import { readStatus } from '../reading/readingQueue';
import {
  activitySummary,
  forecast,
  heatLevel,
  heatmap,
  progressByStatus,
  ratingsPerDay,
  retention,
  weeklyProgress,
  type StatusCounts,
} from '../lib/stats';
import { milestones, nextGoals } from '../lib/milestones';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

function shortDate(t: number): string {
  const d = new Date(t);
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

function weekdayName(t: number, i: number): string {
  if (i === 0) return 'heute';
  if (i === 1) return 'morgen';
  return WEEKDAYS[(new Date(t).getDay() + 6) % 7];
}

function Milestones({ list }: { list: Milestone[] }) {
  const goals = nextGoals(list);
  const done = list.filter((m) => m.achieved).reverse();
  return (
    <section className="card">
      <h3>Meilensteine</h3>
      {goals.length > 0 && (
        <>
          <h4>Als Nächstes</h4>
          <ul className="goal-list">
            {goals.map((m) => (
              <li key={m.id}>
                <span className="goal-icon">{m.icon}</span>
                <span className="goal-text">
                  {m.title}
                  <span className="goal-bar">
                    <span style={{ width: `${Math.min(100, (m.value / m.target) * 100)}%` }} />
                  </span>
                </span>
                <span className="muted small">
                  {m.value.toLocaleString('de-DE')}/{m.target.toLocaleString('de-DE')}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {done.length > 0 ? (
        <>
          <h4>Erreicht ({done.length})</h4>
          <div className="badge-list">
            {done.map((m) => (
              <span key={m.id} className="badge-chip">
                {m.icon} {m.title}
              </span>
            ))}
          </div>
        </>
      ) : (
        <p className="muted small">Noch keiner – der erste kommt nach 10 gelernten Wörtern.</p>
      )}
    </section>
  );
}

/** Gestapelter Balken neu / lernt / sicher */
function StatusBar({ c }: { c: StatusCounts }) {
  const pct = (n: number) => `${(n / Math.max(1, c.total)) * 100}%`;
  return (
    <div className="stack-bar" role="img" aria-label={`${c.sicher} sicher, ${c.lernt} lernt, ${c.neu} neu`}>
      <span className="seg-sicher" style={{ width: pct(c.sicher) }} />
      <span className="seg-lernt" style={{ width: pct(c.lernt) }} />
      <span className="seg-neu" style={{ width: pct(c.neu) }} />
    </div>
  );
}

export function Stats() {
  const words = useWords();
  const reviews = useReviews();
  const reading = useReadingCards();

  const data = useMemo(() => {
    if (!words || !reviews || !reading) return null;
    const now = Date.now();
    // Lerntage: Vokabeln UND Lesen zählen
    const perDay = ratingsPerDay([...reviews, ...reading]);
    const read = reading.filter((c) => c.direction === 'jp_de' && c.state !== 0);
    return {
      activity: activitySummary(perDay, now),
      heat: heatmap(perDay, now),
      progress: progressByStatus(words, reviews),
      weeks: weeklyProgress(reviews, now),
      retention: retention(reviews, now),
      forecast: forecast(words, reviews, now),
      problems: problemWordIds(reviews).size,
      milestones: milestones({ words, reviews, reading, now }),
      reading: {
        read: read.length,
        sicher: read.filter((c) => readStatus(c) === 'sicher').length,
        translated: reading.filter((c) => c.direction === 'de_jp' && c.state !== 0).length,
        retention: retention(reading, now),
      },
    };
  }, [words, reviews, reading]);

  if (!data) return <div className="page">Lade …</div>;
  const { activity: a, progress: p } = data;
  const maxWeek = Math.max(1, ...data.weeks.map((w) => w.newWords));
  const maxDue = Math.max(1, ...data.forecast.map((f) => f.count));
  const sicherPct = p.all.total ? Math.round((p.all.sicher / p.all.total) * 100) : 0;

  return (
    <div className="page stats-page">
      <h2>Statistik</h2>

      {/* ---------- Lerntage ---------- */}
      <section className="card">
        <h3>Lerntage</h3>
        <div className="stats">
          <div>
            <b>{a.streak}</b>
            <span>{a.streak === 1 ? 'Tag in Folge' : 'Tage in Folge'}</span>
          </div>
          <div>
            <b>{a.longest}</b>
            <span>längste Serie</span>
          </div>
          <div>
            <b>{a.learnedDays}</b>
            <span>Lerntage (30 Tage)</span>
          </div>
          <div>
            <b>{a.missedDays}</b>
            <span>ausgelassen (30 Tage)</span>
          </div>
        </div>
        <div className="heatmap" aria-label="Kalender der Lerntage">
          <div className="heat-labels">
            {WEEKDAYS.map((d, i) => (
              <span key={d}>{i % 2 === 0 ? d : ''}</span>
            ))}
          </div>
          {data.heat.map((week) => (
            <div key={week[0].key} className="heat-week">
              {week.map((d) => (
                <span
                  key={d.key}
                  className={d.future ? 'heat-day future' : `heat-day l${heatLevel(d.count)}`}
                  title={d.future ? '' : `${d.key.split('-').reverse().join('.')}: ${d.count} Bewertungen`}
                />
              ))}
            </div>
          ))}
        </div>
        <p className="muted small">
          {a.totalDays} Lerntage und {a.totalRatings} Bewertungen insgesamt · heute {a.today}
        </p>
      </section>

      {/* ---------- Meilensteine ---------- */}
      <Milestones list={data.milestones} />

      {/* ---------- Fortschritt ---------- */}
      <section className="card">
        <h3>Fortschritt</h3>
        <p className="big-number">
          <b>{p.all.sicher}</b> von {p.all.total} Vokabeln sicher <span className="muted">({sicherPct} %)</span>
        </p>
        <StatusBar c={p.all} />
        <div className="legend small">
          <span>
            <i className="seg-sicher" /> sicher {p.all.sicher}
          </span>
          <span>
            <i className="seg-lernt" /> lernt {p.all.lernt}
          </span>
          <span>
            <i className="seg-neu" /> neu {p.all.neu}
          </span>
        </div>
        <p className="muted small">„Sicher“ = in beiden Richtungen mindestens 21 Tage Abstand bis zur nächsten Wiederholung.</p>

        {p.byLesson.length > 1 && (
          <>
            <h4>Je Lektion</h4>
            <ul className="lesson-bars">
              {p.byLesson.map(({ lesson, counts }) => (
                <li key={lesson ?? 'ohne'}>
                  <span className="lesson-name">{lesson !== undefined ? `L${lesson}` : 'ohne'}</span>
                  <StatusBar c={counts} />
                  <span className="muted small">
                    {counts.sicher}/{counts.total}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        <h4>Neue Vokabeln pro Woche</h4>
        <div className="bars" role="img" aria-label="Neu gelernte Vokabeln der letzten 12 Wochen">
          {data.weeks.map((w) => (
            <div key={w.start} className="bar-col" title={`Woche ab ${shortDate(w.start)}: ${w.newWords} neu, ${w.ratings} Bewertungen`}>
              <span className="bar-value">{w.newWords || ''}</span>
              <span className="bar" style={{ height: `${(w.newWords / maxWeek) * 100}%` }} />
              <span className="bar-label">{shortDate(w.start)}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- Qualität ---------- */}
      <section className="card">
        <h3>Wie gut sitzt es?</h3>
        <div className="stats">
          <div>
            <b>{data.retention.rate === null ? '–' : `${Math.round(data.retention.rate * 100)} %`}</b>
            <span>gewusst bei Wiederholungen (30 Tage)</span>
          </div>
          <div>
            <b>{data.problems}</b>
            <span>Problemwörter</span>
          </div>
        </div>
        <p className="muted small">
          Ziel von FSRS sind etwa 90 %. Deutlich weniger heißt: zu viele neue Wörter auf einmal oder zu lange Pausen.
        </p>
        {data.problems > 0 && (
          <button type="button" onClick={() => navigate('/lernen?problem=1')}>
            Problemwörter üben
          </button>
        )}
      </section>

      {/* ---------- Lesen ---------- */}
      <section className="card">
        <h3>Lesen</h3>
        <div className="stats">
          <div>
            <b>{data.reading.read}</b>
            <span>Sätze/Texte gelesen</span>
          </div>
          <div>
            <b>{data.reading.sicher}</b>
            <span>sicher verstanden</span>
          </div>
          <div>
            <b>{data.reading.translated}</b>
            <span>ins Japanische übersetzt</span>
          </div>
          <div>
            <b>{data.reading.retention.rate === null ? '–' : `${Math.round(data.reading.retention.rate * 100)} %`}</b>
            <span>bei Wiederholung verstanden (30 Tage)</span>
          </div>
        </div>
      </section>

      {/* ---------- Vorschau ---------- */}
      <section className="card">
        <h3>Fällig in den nächsten 7 Tagen</h3>
        <div className="bars" role="img" aria-label="Fällige Karten der nächsten 7 Tage">
          {data.forecast.map((f, i) => (
            <div key={f.day} className="bar-col">
              <span className="bar-value">{f.count || ''}</span>
              <span className="bar due" style={{ height: `${(f.count / maxDue) * 100}%` }} />
              <span className="bar-label">{weekdayName(f.day, i)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
