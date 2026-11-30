import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { permissionStatus, runAlertCheck, saveConfig, sendTestNotification, setupAlerts } from './src/alerts';
import WEATHER_HTML from './src/weatherHtml';

// The UI lives in web/ (HTML/CSS/JS) and is inlined into src/weatherHtml.ts by
// `node scripts/embed-html.js`. The page is served from https://localhost so it is a
// secure context (geolocation works) and can call the free weather APIs directly.
const BASE_URL = 'https://localhost';

function openExternally(url: string) {
  if (/^https?:\/\//i.test(url)) Linking.openURL(url).catch(() => {});
}

export default function App() {
  const web = useRef<WebView>(null);

  // Tell the page whether notifications are allowed (shown in Settings → Alerts).
  const sendPerm = (perm: string) =>
    web.current?.injectJavaScript(`window.__skypulseNative && window.__skypulseNative(${JSON.stringify({ perm })}); true;`);

  useEffect(() => {
    setupAlerts(true).then((perm) => { sendPerm(perm); runAlertCheck().catch(() => {}); });
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') { runAlertCheck().catch(() => {}); permissionStatus().then(sendPerm); }
    });
    // Tapping a news notification opens the story; weather notifications just open the app.
    const openFrom = (r: Notifications.NotificationResponse | null) => {
      const url = r?.notification.request.content.data?.url;
      if (typeof url === 'string' && url) openExternally(url);
    };
    const tap = Notifications.addNotificationResponseReceivedListener(openFrom);
    Notifications.getLastNotificationResponseAsync().then(openFrom).catch(() => {});
    return () => { appState.remove(); tap.remove(); };
  }, []);

  const onMessage = async (e: WebViewMessageEvent) => {
    let msg: { type?: string; prefs?: object; region?: string; place?: object | null };
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (msg.type === 'config') {
      await saveConfig(msg);
      runAlertCheck().catch(() => {});
    } else if (msg.type === 'requestPermission') {
      const perm = await setupAlerts(true);
      sendPerm(perm);
      if (perm === 'denied') Linking.openSettings().catch(() => {});
      else runAlertCheck().catch(() => {});
    } else if (msg.type === 'test') {
      sendTestNotification().catch(() => {});
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#0A1628" />
      <WebView
        ref={web}
        source={{ html: WEATHER_HTML, baseUrl: BASE_URL }}
        style={styles.webview}
        geolocationEnabled
        javaScriptEnabled
        domStorageEnabled
        originWhitelist={['*']}
        mixedContentMode="compatibility"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        setSupportMultipleWindows
        backgroundColor="#0A1628"
        onMessage={onMessage}
        onLoadEnd={() => permissionStatus().then(sendPerm)}
        onPermissionRequest={(request) => request.grant(request.resources)}
        // Keep the app page in the WebView; links to other sites (news stories, map credits, Windy) open in the browser.
        onShouldStartLoadWithRequest={(req) => {
          const url = req.url || '';
          if (url.startsWith(BASE_URL) || url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) return true;
          if ((req as { isTopFrame?: boolean }).isTopFrame === false) return true; // iframes (Windy map)
          openExternally(url);
          return false;
        }}
        onOpenWindow={(e) => openExternally(e.nativeEvent.targetUrl)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A1628' },
  webview: { flex: 1, backgroundColor: '#0A1628' },
});
