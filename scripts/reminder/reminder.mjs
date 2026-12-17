// Lern-Erinnerung per Push – wird stündlich vom GitHub-Job im PRIVATEN Daten-Repo gestartet:
//   node reminder.mjs <ordner-des-daten-repos> [--test]
//
// Liest dort:
//   tango-sync.json        Lerndaten (von der App synchronisiert)
//   tango-push.json        angemeldete Geräte mit Uhrzeit und Zeitzone (schreibt die App)
//   tango-push-state.json  wann zuletzt erinnert wurde (schreibt NUR dieser Job)
// --test schickt sofort an alle Geräte eine Test-Nachricht.
//
// Umgebungsvariablen: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (Geheimnis im Daten-Repo)

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sendNotification } from 'web-push';
import { activity, decide, decideWeekly, localDay, message, MINI_ACTION, streakUntilYesterday, summary, weeklyMessage, weekSummary } from './reminderCore.mjs';

const dir = process.argv[2];
const test = process.argv.includes('--test');
if (!dir) {
  console.error('Aufruf: node reminder.mjs <daten-ordner> [--test]');
  process.exit(1);
}

const readJson = (name, fallback) => {
  const p = join(dir, name);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback;
};

const push = readJson('tango-push.json', { devices: [] });
const devices = (push.devices ?? []).filter((d) => d.enabled !== false && d.subscription?.endpoint);
if (devices.length === 0) {
  console.log('Keine Geräte für Erinnerungen angemeldet.');
  process.exit(0);
}

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  console.error('VAPID_PRIVATE_KEY fehlt – bitte als Secret im Daten-Repo anlegen (siehe README der App).');
  process.exit(1);
}
const vapidDetails = {
  subject: 'https://salamimeister.github.io/tango/',
  publicKey: VAPID_PUBLIC_KEY,
  privateKey: VAPID_PRIVATE_KEY,
};

const snapshot = readJson('tango-sync.json', {});
const state = readJson('tango-push-state.json', {});
const now = Date.now();
const sum = summary(snapshot, now);
let changed = false;

for (const d of devices) {
  const tz = d.tz || 'Europe/Berlin';
  const key = d.id;
  const s = state[key] ?? {};
  // Abgemeldetes Gerät überspringen – außer die App hat sich inzwischen neu angemeldet
  if (s.gone && s.endpoint === d.subscription.endpoint && !test) continue;

  const act = activity(snapshot, tz);
  const today = localDay(now, tz);
  const hour = d.hour ?? 19;
  const something = sum.due + sum.fresh > 0;
  let msg;
  let weekly = false;
  if (test) {
    msg = { title: 'Tango: Test 🔔', body: 'Erinnerungen funktionieren. ' + message({ idle: 1, streak: 0, sum }).body, actions: [MINI_ACTION] };
  } else {
    const week = weekSummary(snapshot, now, tz);
    if (d.weekly !== false && week.days > 0 && decideWeekly({ now, tz, hour, lastWeekly: s.lastWeekly ?? null })) {
      // Sonntags: Wochenrückblick statt (nicht zusätzlich zur) Erinnerung
      console.log(`${d.name ?? key}: Wochenrückblick (${week.days} Lerntage)`);
      msg = { ...weeklyMessage(week, sum), actions: !week.practicedToday && something ? [MINI_ACTION] : [] };
      weekly = true;
    } else {
      const r = decide({ now, tz, hour, lastSent: s.lastSent ?? null, lastActive: act.last, subscribedAt: d.created });
      console.log(`${d.name ?? key}: ${r.send ? 'erinnern' : r.reason}${r.idle !== undefined ? ` (Pause: ${r.idle} ${r.idle === 1 ? 'Tag' : 'Tage'})` : ''}`);
      if (!r.send) continue;
      msg = { ...message({ idle: r.idle, streak: streakUntilYesterday(act.days, today), sum }), actions: something ? [MINI_ACTION] : [] };
    }
  }

  try {
    await sendNotification(d.subscription, JSON.stringify({ ...msg, url: './' }), {
      vapidDetails,
      TTL: 6 * 3600, // höchstens 6 Std. zustellen, danach verwerfen (Handy aus)
      urgency: 'normal',
    });
    console.log(`  gesendet: ${msg.title} – ${msg.body}`);
    if (!test) {
      state[key] = { ...s, lastSent: today, gone: false, ...(weekly ? { lastWeekly: today } : {}) };
      changed = true;
    }
  } catch (e) {
    const code = e?.statusCode;
    console.error(`  Fehler beim Senden (${code ?? e?.message})`);
    // 404/410: Anmeldung gibt es nicht mehr (App deinstalliert, Berechtigung entzogen)
    if (code === 404 || code === 410) {
      state[key] = { ...s, gone: true, endpoint: d.subscription.endpoint };
      changed = true;
    }
  }
}

if (changed) {
  writeFileSync(join(dir, 'tango-push-state.json'), JSON.stringify(state, null, 2) + '\n');
  console.log('Zustand gespeichert.');
}
