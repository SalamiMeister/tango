// Einstellungen → Erinnerungen: Push-Benachrichtigungen ein/aus, Uhrzeit, Test.

import { useEffect, useState } from 'react';
import {
  currentSubscription,
  disableReminders,
  enableReminders,
  pushSupported,
  reminderHour,
  reminderWeekly,
  setReminderHour,
  setReminderWeekly,
  showLocalTest,
} from '../sync/reminders';
import { getSyncConfig } from '../sync/syncManager';
import { setPref } from '../lib/localPrefs';
import { useToast } from './Toast';

const HOURS = Array.from({ length: 15 }, (_, i) => i + 7); // 7–21 Uhr

export function ReminderSettings() {
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  const [hour, setHour] = useState(reminderHour);
  const [weekly, setWeekly] = useState(reminderWeekly);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const supported = pushSupported();
  const synced = !!getSyncConfig();

  useEffect(() => {
    currentSubscription()
      .then((s) => setOn(!!s && Notification.permission === 'granted'))
      .catch(() => setOn(false));
  }, []);

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    setError('');
    try {
      await fn();
      toast(ok);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h3>Erinnerungen</h3>
      <p className="muted small">
        Tango erinnert dich per Benachrichtigung, wenn du an einem Tag noch nicht geübt hast. Machst du länger Pause,
        wird es seltener: die ersten 3 Tage täglich, dann jeden 2.–3. Tag, ab zwei Wochen einmal pro Woche, nach gut
        zwei Monaten gar nicht mehr. Sobald du wieder übst, geht es von vorn los. Mit dem Knopf „Nur 5 Karten“ in
        der Benachrichtigung startest du direkt eine Mini-Runde.
      </p>

      {!supported ? (
        <p className="warn small">Dieser Browser unterstützt keine Push-Benachrichtigungen.</p>
      ) : !synced ? (
        <p className="warn small">Erinnerungen brauchen die Synchronisation – bitte oben zuerst einrichten.</p>
      ) : (
        <>
          <label>
            <span>Erinnern ab</span>
            <select
              value={hour}
              disabled={busy}
              onChange={(e) => {
                const h = Number(e.target.value);
                setHour(h);
                if (on) run(() => setReminderHour(h), `Erinnerung ab ${h} Uhr`);
              }}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {h} Uhr
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={weekly}
              disabled={busy}
              onChange={(e) => {
                const w = e.target.checked;
                setWeekly(w);
                if (on) run(() => setReminderWeekly(w), w ? 'Wochenrückblick an' : 'Wochenrückblick aus');
                else setPref('pushWeekly', w);
              }}
            />
            <span>Sonntags Wochenrückblick (Lerntage, Karten, neue Wörter)</span>
          </label>
          <div className="row wrap">
            {on ? (
              <>
                <button type="button" disabled={busy} onClick={() => run(showLocalTest, 'Test-Benachrichtigung angezeigt')}>
                  Test anzeigen
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => run(async () => {
                    await disableReminders();
                    setOn(false);
                  }, 'Erinnerungen ausgeschaltet')}
                >
                  Ausschalten
                </button>
              </>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={busy || on === null}
                onClick={() => run(async () => {
                  await enableReminders(hour, weekly);
                  setOn(true);
                }, 'Erinnerungen eingeschaltet')}
              >
                {busy ? 'Einen Moment …' : 'Erinnerungen auf diesem Gerät einschalten'}
              </button>
            )}
          </div>
          {on && <p className="muted small">✓ Auf diesem Gerät eingeschaltet (ab {hour} Uhr, wenn du noch nicht geübt hast).</p>}
          {error && <p className="error small">{error}</p>}
        </>
      )}
    </div>
  );
}
