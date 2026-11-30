/**
 * Phone alerts: breaking news, big market moves and severe weather at the user's location.
 *
 * A background task (Android WorkManager via expo-background-task) runs about every 15 minutes,
 * even when the app is closed, and the same check runs whenever the app is opened. The decision
 * logic is shared with the website: web/alertcore.js (AlertCore.check).
 *
 * The WebView page tells us the user's alert preferences, state/region and home location
 * (postMessage { type: 'config', prefs, region, place }); we keep that in AsyncStorage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AlertCore = require('../web/alertcore.js');

export const TASK = 'skypulse-alert-check';
const KEY = 'skypulse.alertState';
const CHANNEL = 'alerts';

type Note = { id: string; title: string; body: string; url?: string; level?: string };

let running: Promise<unknown> | null = null;

/** Run one check (never two at once). Returns the notifications sent. */
export function runAlertCheck(): Promise<unknown> {
  if (running) return running;
  running = (async () => {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return [];
    return AlertCore.check({
      fetchJSON: async (url: string) => {
        const r = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      },
      load: async () => { const s = await AsyncStorage.getItem(KEY); return s ? JSON.parse(s) : null; },
      save: (st: object) => AsyncStorage.setItem(KEY, JSON.stringify(st)),
      notify: (n: Note) => Notifications.scheduleNotificationAsync({
        content: {
          title: n.title,
          body: n.body,
          data: { url: n.url || '' },
          priority: n.level === 'critical' ? Notifications.AndroidNotificationPriority.MAX : Notifications.AndroidNotificationPriority.HIGH,
        },
        trigger: { channelId: CHANNEL },
      }),
    }, {});
  })().finally(() => { running = null; });
  return running;
}

// Must be defined at module scope so Android can run it with the app closed.
TaskManager.defineTask(TASK, async () => {
  try {
    await runAlertCheck();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Save what the page told us (prefs / region / home place). */
export async function saveConfig(msg: { prefs?: object; region?: string; place?: object | null }) {
  const s = await AsyncStorage.getItem(KEY);
  const st = s ? JSON.parse(s) : {};
  if (msg.prefs) st.prefs = msg.prefs;
  if (typeof msg.region === 'string') st.region = msg.region;
  if (msg.place) st.place = msg.place;
  await AsyncStorage.setItem(KEY, JSON.stringify(st));
}

/** Channel, permission prompt (first launch) and background task registration. Returns permission status. */
export async function setupAlerts(askPermission = true): Promise<string> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Breaking news & severe weather',
    description: 'Breaking news, major news in your state, big market moves and severe weather at your location',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#00c9b1',
  });
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain && askPermission) perm = await Notifications.requestPermissionsAsync();
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status === BackgroundTask.BackgroundTaskStatus.Available && !(await TaskManager.isTaskRegisteredAsync(TASK))) {
      await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
    }
  } catch (e) { /* background tasks unavailable — alerts still run when the app is opened */ }
  return perm.granted ? 'granted' : perm.canAskAgain ? 'default' : 'denied';
}

export async function permissionStatus(): Promise<string> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'default' : 'denied';
}

export function sendTestNotification() {
  return Notifications.scheduleNotificationAsync({
    content: { title: '🔔 SkyPulse test alert', body: 'Notifications are working. You will be alerted about breaking news and severe weather.', data: { url: '' } },
    trigger: { channelId: CHANNEL },
  });
}
