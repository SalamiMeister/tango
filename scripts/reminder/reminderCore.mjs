// Lern-Erinnerung: WANN wird erinnert und WAS steht in der Nachricht? (pur, gut testbar)
// Läuft im GitHub-Job des privaten Daten-Repos (siehe reminder.mjs), nicht in der App.

/**
 * An diesen Tagen ohne Üben wird erinnert (Tag 1 = gestern zuletzt geübt).
 * Erst täglich, dann immer seltener – nach gut zwei Monaten Pause gar nicht mehr.
 */
export const SCHEDULE = [1, 2, 3, 5, 7, 10, 14, 21, 28, 35, 42, 49, 56, 63];

/** Spätestens bis zu dieser Stunde (Ortszeit) wird noch erinnert – danach lieber nicht mehr stören. */
export const LATEST_HOUR = 22;

/** Lokales Datum „2026-12-17“ in einer Zeitzone. */
export function localDay(t, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}

/** Lokale Stunde 0–23 in einer Zeitzone. */
export function localHour(t, tz) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(t));
  return h % 24;
}

/** Ganze Tage zwischen zwei Datumsangaben „JJJJ-MM-TT“ (b − a). */
export function daysBetween(a, b) {
  const toUtc = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** Alle Bewertungszeitpunkte (Vokabeln und Lesen) aus der Sync-Datei. */
function ratingTimes(snapshot) {
  const out = [];
  for (const r of [...(snapshot.reviews ?? []), ...(snapshot.reading ?? [])]) {
    if (r.deleted) continue;
    for (const h of r.history ?? []) out.push(h.t);
  }
  return out;
}

/** Tage, an denen geübt wurde (lokal), und der letzte Übungszeitpunkt. */
export function activity(snapshot, tz) {
  const times = ratingTimes(snapshot);
  return {
    last: times.length ? Math.max(...times) : null,
    days: new Set(times.map((t) => localDay(t, tz))),
  };
}

/** Serie bis gestern (für „Halte deine Serie“). */
export function streakUntilYesterday(days, today) {
  let n = 0;
  let d = shiftDay(today, -1);
  while (days.has(d)) {
    n++;
    d = shiftDay(d, -1);
  }
  return n;
}

function shiftDay(day, n) {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + n));
  return d.toISOString().slice(0, 10);
}

/** Was wartet gerade? (fällige Karten, neue Vokabeln für heute, fällige Lesekarten) */
export function summary(snapshot, now) {
  const settings = (snapshot.settings ?? []).find((s) => s.key === 'main')?.value ?? {};
  const newPerDay = settings.newPerDay ?? 20;
  const active = new Set((snapshot.words ?? []).filter((w) => !w.deleted && w.active).map((w) => w.id));
  let due = 0;
  let fresh = 0;
  for (const r of snapshot.reviews ?? []) {
    if (r.deleted || !active.has(r.word_id)) continue;
    if (r.state === 0) fresh++;
    else if (r.due <= now) due++;
  }
  const reading = (snapshot.reading ?? []).filter((c) => !c.deleted && c.state !== 0 && c.due <= now).length;
  return { due, fresh: Math.min(fresh, newPerDay), reading };
}

/**
 * Soll dieses Gerät jetzt erinnert werden?
 * - erst ab der gewünschten Uhrzeit, höchstens einmal am Tag, nicht spät abends
 * - nicht, wenn heute schon geübt wurde
 * - je länger die Pause, desto seltener (SCHEDULE)
 */
export function decide({ now, tz, hour, lastSent, lastActive, subscribedAt }) {
  const today = localDay(now, tz);
  const h = localHour(now, tz);
  if (lastSent === today) return { send: false, reason: 'heute schon erinnert' };
  if (h < hour) return { send: false, reason: 'noch zu früh' };
  if (h > LATEST_HOUR) return { send: false, reason: 'zu spät' };
  // Noch nie geübt: ab dem Tag nach dem Einschalten wie „1 Tag Pause“ zählen
  const since = lastActive ?? subscribedAt ?? now;
  const idle = daysBetween(localDay(since, tz), today);
  if (idle <= 0) return { send: false, reason: 'heute schon geübt', idle };
  if (!SCHEDULE.includes(idle)) return { send: false, reason: `Pause-Tag ${idle} – heute nicht`, idle };
  return { send: true, idle };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Text der Benachrichtigung. */
export function message({ idle, streak, sum }) {
  const parts = [];
  if (sum.due) parts.push(`${plural(sum.due, 'Karte', 'Karten')} fällig`);
  if (sum.fresh) parts.push(`${plural(sum.fresh, 'neue Vokabel', 'neue Vokabeln')}`);
  if (sum.reading) parts.push(`${plural(sum.reading, 'Satz', 'Sätze')} zum Lesen`);
  const what = parts.length ? `${parts.join(', ')}.` : 'Ein paar Minuten Japanisch?';

  if (idle <= 1) {
    return {
      title: 'Zeit für Japanisch 🌸',
      body: streak >= 2 ? `${what} Halte deine Serie von ${streak} Tagen!` : what,
    };
  }
  if (idle <= 3) {
    return { title: `Schon ${idle} Tage Pause`, body: `${what} Fünf Minuten reichen schon.` };
  }
  if (idle <= 14) {
    const waiting = sum.due ? `${plural(sum.due, 'Karte wartet', 'Karten warten')} auf dich` : 'Deine Vokabeln warten auf dich';
    return { title: 'Tango vermisst dich 👋', body: `${waiting} – fang einfach mit ein paar an.` };
  }
  const weeks = Math.round(idle / 7);
  return {
    title: 'Lust auf Japanisch?',
    body: `Seit ${weeks} Wochen Pause. Deine Vokabeln sind noch da – eine kurze Runde bringt dich wieder rein.`,
  };
}

// ---------------------------------------------------------------------------
// Wochenrückblick: sonntags ab der gewünschten Uhrzeit, wenn in der Woche geübt wurde.

/** Wochentag 1 (Montag) … 7 (Sonntag) in einer Zeitzone. */
export function localWeekday(t, tz) {
  const d = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(t);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(d) + 1;
}

/** Was in dieser Woche (Montag bis heute) passiert ist. */
export function weekSummary(snapshot, now, tz) {
  const today = localDay(now, tz);
  const monday = shiftDay(today, -(localWeekday(now, tz) - 1));
  const inWeek = (t) => localDay(t, tz) >= monday;
  const days = new Set();
  let ratings = 0;
  const newWords = new Set();
  let sentences = 0;
  for (const r of snapshot.reviews ?? []) {
    if (r.deleted) continue;
    const h = r.history ?? [];
    for (const e of h) {
      if (!inWeek(e.t)) continue;
      ratings++;
      days.add(localDay(e.t, tz));
    }
    if (h.length && inWeek(h[0].t)) newWords.add(r.word_id);
  }
  for (const c of snapshot.reading ?? []) {
    if (c.deleted) continue;
    const h = c.history ?? [];
    for (const e of h) {
      if (!inWeek(e.t)) continue;
      ratings++;
      days.add(localDay(e.t, tz));
    }
    if (c.direction === 'jp_de' && h.length && inWeek(h[0].t)) sentences++;
  }
  return { days: days.size, ratings, newWords: newWords.size, sentences, practicedToday: days.has(today) };
}

/** Ist heute (Sonntag) der Wochenrückblick dran? */
export function decideWeekly({ now, tz, hour, lastWeekly }) {
  const h = localHour(now, tz);
  return localWeekday(now, tz) === 7 && h >= hour && h <= LATEST_HOUR && lastWeekly !== localDay(now, tz);
}

export function weeklyMessage(week, sum) {
  const parts = [
    `${plural(week.days, 'Lerntag', 'Lerntage')}`,
    `${plural(week.ratings, 'Karte', 'Karten')}`,
  ];
  if (week.newWords) parts.push(`${plural(week.newWords, 'neues Wort', 'neue Wörter')}`);
  if (week.sentences) parts.push(`${plural(week.sentences, 'Satz', 'Sätze')} gelesen`);
  let body = `${parts.join(', ')}.`;
  if (week.newWords) body += ` Dein Bäumchen hat ${plural(week.newWords, 'neue Knospe', 'neue Knospen')} 🌸`;
  if (!week.practicedToday && sum.due) body += ` Heute warten noch ${plural(sum.due, 'Karte', 'Karten')}.`;
  return { title: week.days >= 5 ? 'Starke Woche! 🎉' : 'Deine Woche 🌸', body };
}

/** Knopf „Nur 5 Karten“ in der Benachrichtigung (öffnet die Mini-Runde). */
export const MINI_ACTION = { action: 'mini', title: 'Nur 5 Karten', url: './#/lernen?mini=1' };
