// Lern-Erinnerungen per Push: dieses Gerät an- und abmelden.
//
// Ablauf: Das Gerät meldet sich beim Push-Dienst des Browsers an (Chrome → Google) und
// legt die Anmeldung in deinem PRIVATEN Daten-Repo ab (tango-push.json). Ein stündlicher
// GitHub-Job dort schaut, ob du heute schon geübt hast, und schickt sonst eine Nachricht.
// Die App selbst muss dafür nicht geöffnet sein.

import { getPref, setPref } from '../lib/localPrefs';
import { uuid } from '../lib/uuid';
import { readJsonFile, SyncError, writeJsonFile, type SyncConfig } from './github';
import { getSyncConfig } from './syncManager';

/** Öffentlicher Schlüssel für Push (der geheime liegt nur im Daten-Repo als Secret). */
export const VAPID_PUBLIC_KEY = 'BJBqxLrcdadTzZQZcp3tQV8xqj0K_doWlqyU3d23oSd4GhlGNF-VwDh-5PZRi-k2Bn1uNe09dKsQkcvdu7lLSWQ';

export const PUSH_FILE = 'tango-push.json';

export interface PushDevice {
  id: string;
  name: string;
  /** Ab dieser Stunde (Ortszeit) wird erinnert */
  hour: number;
  tz: string;
  created: number;
  enabled: boolean;
  /** Sonntags Wochenrückblick (Standard: an) */
  weekly?: boolean;
  subscription: PushSubscriptionJSON;
}

export interface PushFile {
  devices: PushDevice[];
}

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Eindeutige Kennung dieses Geräts (bleibt gleich, auch bei neuer Anmeldung). */
function deviceId(): string {
  let id = getPref<string>('pushDeviceId', '');
  if (!id) {
    id = uuid();
    setPref('pushDeviceId', id);
  }
  return id;
}

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android-Handy';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone/iPad';
  return 'PC';
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('Die App läuft nicht als installierte App (kein Service Worker). Bitte die installierte App vom Startbildschirm verwenden.');
  return reg;
}

/** Ist dieses Gerät angemeldet? */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export function reminderHour(): number {
  return getPref<number>('pushHour', 19);
}

export function reminderWeekly(): boolean {
  return getPref<boolean>('pushWeekly', true);
}

function requireSync(): SyncConfig {
  const cfg = getSyncConfig();
  if (!cfg) throw new Error('Erinnerungen brauchen die Synchronisation (Mehr → Synchronisation einrichten).');
  return cfg;
}

/** Liest tango-push.json, ändert es und schreibt es zurück (bei gleichzeitiger Änderung: neu versuchen). */
async function updatePushFile(cfg: SyncConfig, change: (f: PushFile) => PushFile, message: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const { data, sha } = await readJsonFile<PushFile>(cfg, PUSH_FILE);
    const next = change(data ?? { devices: [] });
    try {
      await writeJsonFile(cfg, PUSH_FILE, next, sha, message);
      return;
    } catch (e) {
      if (e instanceof SyncError && e.kind === 'conflict' && attempt < 3) continue;
      throw e;
    }
  }
}

/** Erinnerungen auf diesem Gerät einschalten (fragt nach der Erlaubnis für Benachrichtigungen). */
export async function enableReminders(hour: number, weekly = reminderWeekly()): Promise<void> {
  const cfg = requireSync();
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Benachrichtigungen sind nicht erlaubt. In den Android-Einstellungen → Apps → Tango → Benachrichtigungen erlauben.');
  }
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(VAPID_PUBLIC_KEY) }));
  const id = deviceId();
  const device: PushDevice = {
    id,
    name: deviceName(),
    hour,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
    created: Date.now(),
    enabled: true,
    weekly,
    subscription: sub.toJSON(),
  };
  await updatePushFile(
    cfg,
    (f) => {
      const old = f.devices.find((d) => d.id === id);
      return { devices: [...f.devices.filter((d) => d.id !== id), { ...device, created: old?.created ?? device.created }] };
    },
    `Erinnerungen eingeschaltet (${device.name})`,
  );
  setPref('pushHour', hour);
}

/** Uhrzeit ändern (nur wenn angemeldet). */
export async function setReminderHour(hour: number): Promise<void> {
  setPref('pushHour', hour);
  const cfg = requireSync();
  const id = deviceId();
  await updatePushFile(
    cfg,
    (f) => ({ devices: f.devices.map((d) => (d.id === id ? { ...d, hour } : d)) }),
    `Erinnerung um ${hour} Uhr`,
  );
}

/** Wochenrückblick am Sonntag an/aus (nur wenn angemeldet). */
export async function setReminderWeekly(weekly: boolean): Promise<void> {
  setPref('pushWeekly', weekly);
  const cfg = requireSync();
  const id = deviceId();
  await updatePushFile(
    cfg,
    (f) => ({ devices: f.devices.map((d) => (d.id === id ? { ...d, weekly } : d)) }),
    weekly ? 'Wochenrückblick an' : 'Wochenrückblick aus',
  );
}

/** Erinnerungen auf diesem Gerät ausschalten. */
export async function disableReminders(): Promise<void> {
  const sub = await currentSubscription();
  await sub?.unsubscribe();
  const cfg = getSyncConfig();
  if (!cfg) return;
  const id = deviceId();
  await updatePushFile(cfg, (f) => ({ devices: f.devices.filter((d) => d.id !== id) }), 'Erinnerungen ausgeschaltet');
}

/** Zeigt sofort eine Benachrichtigung auf diesem Gerät (prüft Erlaubnis und Darstellung). */
export async function showLocalTest(): Promise<void> {
  const reg = await registration();
  await reg.showNotification('Tango: Test 🔔', {
    body: 'So sieht die Erinnerung aus. Antippen öffnet Tango.',
    icon: `${import.meta.env.BASE_URL}icon-192.png`,
    badge: `${import.meta.env.BASE_URL}badge-96.png`,
    tag: 'tango-erinnerung',
    data: { url: './' },
  });
}
