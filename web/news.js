/* SkyPulse — News tab, markets strip and alert notifications.
 * Uses globals from app.js ($, esc, store, getJSON, toast, S, state) at call time,
 * and AlertCore from alertcore.js. */

// In the Android app the page is served from https://localhost; on the website it sits next to data/.
const IN_APP = !!window.ReactNativeWebView || location.origin === 'https://localhost';
let FEED = IN_APP || location.protocol === 'file:' ? AlertCore.FEED_URL : new URL('.', location.href).href;

const NEWS_FEEDS = [['top', 'Top'], ['regional', 'My state'], ['national', 'India'], ['international', 'World']];
const NEWS_CATS = [['all', 'All'], ['politics', 'Politics'], ['markets', 'Stock market'], ['business', 'Business'], ['sports', 'Sports'], ['tech', 'Tech'],
  ['entertainment', 'Entertainment'], ['health', 'Health'], ['science', 'Science'], ['weather', 'Weather'], ['crime', 'Crime']];
const CAT_META = { politics: ['🏛️', 'Politics'], markets: ['📈', 'Stock market'], business: ['💼', 'Business'], sports: ['🏏', 'Sports'], tech: ['💻', 'Tech'],
  entertainment: ['🎬', 'Entertainment'], health: ['🩺', 'Health'], science: ['🔬', 'Science'], weather: ['🌦️', 'Weather'], crime: ['🚨', 'Crime'], general: ['📰', 'General'] };

const News = { data: null, alerts: null, regional: {}, feed: store.get('newsFeed', 'top'), cat: 'all', q: '', loadedAt: 0, loading: false };

function ago(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
function newsRegion() { return S.newsRegion && S.newsRegion !== 'auto' ? S.newsRegion : AlertCore.regionFor(state.place); }
function regionName(slug) { const r = AlertCore.REGIONS.find((n) => AlertCore.slug(n) === slug); return r || ''; }

async function loadNews(force) {
  if (News.loading) return;
  if (!force && News.data && Date.now() - News.loadedAt < 5 * 60000) { renderNews(); return; }
  News.loading = true;
  if (!News.data) $('#news-list').innerHTML = '<div class="skel">Loading the latest news…</div>';
  $('#news-refresh') && $('#news-refresh').classList.add('spin');
  const t = Math.floor(Date.now() / 60000);
  try {
    let data;
    try { data = await getJSON(`${FEED}data/news.json?t=${t}`); }
    catch (e) {
      if (FEED === AlertCore.FEED_URL) throw e;
      FEED = AlertCore.FEED_URL; // website without its own data/ (e.g. Pages not deployed yet): use the news-data branch
      data = await getJSON(`${FEED}data/news.json?t=${t}`);
    }
    const alerts = await getJSON(`${FEED}data/alerts.json?t=${t}`).catch(() => null);
    News.data = data; News.alerts = alerts; News.loadedAt = Date.now();
    const r = newsRegion();
    if (r) await loadRegion(r, force);
  } catch (e) {
    if (!News.data) $('#news-list').innerHTML = `<div class="skel err">Couldn’t load the news (${esc(e.message)}).<br><br><button class="pill-btn" data-news-refresh>Try again</button></div>`;
  } finally {
    News.loading = false;
    $('#news-refresh') && $('#news-refresh').classList.remove('spin');
  }
  if (News.data) renderNews();
}
async function loadRegion(slug, force) {
  const have = News.regional[slug];
  if (have && !force && Date.now() - have._at < 5 * 60000) return have;
  try {
    const j = await getJSON(`${FEED}data/regional/${slug}.json?t=${Math.floor(Date.now() / 60000)}`);
    j._at = Date.now(); News.regional[slug] = j; return j;
  } catch (e) { return null; }
}

function newsItems() {
  const d = News.data; if (!d) return [];
  const { feed, cat } = News;
  const region = newsRegion();
  let base = feed === 'regional' ? ((News.regional[region] || {}).items || []) : (d.sections[feed] || []);
  if (feed === 'top') { // Top also mixes in a few local stories
    const local = ((News.regional[region] || {}).items || []).slice(0, 6).map((it) => ({ ...it, local: true }));
    base = base.concat(local);
  }
  let list = cat === 'all' ? base : base.filter((it) => it.c === cat);
  if (cat !== 'all' && (feed === 'top' || feed === 'national') && d.sections[cat]) list = list.concat(d.sections[cat]);
  const seen = new Set();
  list = list.filter((it) => (seen.has(it.id) ? false : seen.add(it.id)));
  if (News.q) { const q = News.q.toLowerCase(); list = list.filter((it) => (it.t + ' ' + it.s + ' ' + (it.d || '')).toLowerCase().includes(q)); }
  return list.sort((a, b) => b.p - a.p).slice(0, 80);
}

function sparkline(series, up) {
  if (!series || series.length < 2) return '';
  const w = 70, h = 22, mn = Math.min(...series), mx = Math.max(...series), r = mx - mn || 1;
  const pts = series.map((v, i) => `${((i / (series.length - 1)) * w).toFixed(1)},${(h - ((v - mn) / r) * h).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${up ? 'var(--up)' : 'var(--down)'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}
function renderMarkets() {
  const m = (News.data && News.data.markets) || [];
  if (!m.length) return '';
  const fmt = (v) => v.toLocaleString('en-IN', { maximumFractionDigits: v < 1000 ? 2 : 0 });
  return `<div class="mkt-strip">${m.map((q) => {
    const up = q.pct >= 0;
    return `<div class="mkt"><div class="mkt-n">${esc(q.name)}</div><div class="mkt-p num">${fmt(q.price)}</div>
      <div class="mkt-c num ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(q.pct).toFixed(2)}%</div>${sparkline(q.series, up)}</div>`;
  }).join('')}</div>`;
}

function renderNewsAlerts() {
  const list = AlertCore.pickNews(News.alerts && News.alerts.alerts, { alertNews: 'on', alertRegional: 'on', alertMarkets: 'on' }, newsRegion(), 24).slice(0, 4);
  if (!list.length) return '';
  return `<div class="card"><div class="card-h"><span class="card-t">Important now</span></div><div class="alerts">${list.map((a) => `
    <a class="alert ${a.level === 'critical' ? 'critical' : 'serious'} news-alert" href="${esc(a.url)}" target="_blank" rel="noopener">
      <div class="alert-i">${a.kind === 'market' ? '📈' : a.scope === 'regional' ? '📍' : a.level === 'critical' ? '🔴' : '📰'}</div>
      <div style="min-width:0"><div class="alert-sev">${a.kind === 'market' ? 'Market move' : a.scope === 'regional' ? 'Regional' : a.scope === 'international' ? 'World' : 'India'} · ${ago(a.first || a.p)}</div>
      <div class="alert-t">${esc(a.title)}</div><div class="alert-d">${esc(a.body || '')}</div></div></a>`).join('')}</div></div>`;
}

function renderNews() {
  const d = News.data; if (!d) return;
  const region = newsRegion();
  $('#news-updated').textContent = `Updated ${ago(d.updated)} · new stories every 15 minutes`;
  $('#news-feeds').innerHTML = NEWS_FEEDS.map(([k, n]) => `<button data-nf="${k}" class="${News.feed === k ? 'active' : ''}">${k === 'regional' && region ? esc(regionName(region)) : n}</button>`).join('');
  $('#news-cats').innerHTML = NEWS_CATS.map(([k, n]) => `<button class="chip ${News.cat === k ? 'active' : ''}" data-nc="${k}">${k === 'all' ? '' : CAT_META[k][0] + ' '}${n}</button>`).join('');
  $('#news-head').innerHTML = renderNewsAlerts() + ((News.cat === 'all' && (News.feed === 'top' || News.feed === 'national')) || News.cat === 'markets' || News.cat === 'business' ? renderMarkets() : '');

  const regionRow = $('#news-region');
  if (News.feed === 'regional') {
    const opts = AlertCore.REGIONS.map((n) => `<option value="${AlertCore.slug(n)}" ${AlertCore.slug(n) === region ? 'selected' : ''}>${esc(n)}</option>`).join('');
    regionRow.innerHTML = `<label for="region-sel">State / UT</label><select id="region-sel"><option value="auto">Auto (my location${AlertCore.regionFor(state.place) ? ': ' + esc(regionName(AlertCore.regionFor(state.place))) : ''})</option>${opts}</select>`;
    $('#region-sel').value = S.newsRegion && S.newsRegion !== 'auto' ? S.newsRegion : 'auto';
    regionRow.classList.remove('hidden');
  } else regionRow.classList.add('hidden');

  if (News.feed === 'regional' && !region) {
    $('#news-list').innerHTML = '<div class="skel">Regional news covers Indian states and union territories. Your location is outside India — pick a state above.</div>';
    return;
  }
  if (News.feed === 'regional' && !News.regional[region]) { $('#news-list').innerHTML = '<div class="skel">Loading…</div>'; loadRegion(region).then(renderNews); return; }
  const items = newsItems();
  $('#news-list').innerHTML = items.length ? items.map((it) => {
    const [icon, label] = CAT_META[it.c] || CAT_META.general;
    return `<a class="ni" href="${esc(it.u)}" target="_blank" rel="noopener">
      <div class="ni-body">
        <div class="ni-meta"><span class="ni-cat c-${esc(it.c)}">${icon} ${label}</span>${it.local ? '<span class="ni-local">📍 Local</span>' : ''}<span>${esc(it.s)}</span><span>· ${ago(it.p)}</span></div>
        <div class="ni-t">${esc(it.t)}</div>
        ${it.d ? `<div class="ni-d">${esc(it.d)}</div>` : ''}
      </div>
      ${it.img ? `<img class="ni-img" src="${esc(it.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    </a>`;
  }).join('') : '<div class="skel">No stories match.</div>';
}

function wireNews() {
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-nf]');
    if (f) { News.feed = f.dataset.nf; store.set('newsFeed', News.feed); renderNews(); $('#page-news').scrollTop = 0; return; }
    const c = e.target.closest('[data-nc]');
    if (c) { News.cat = c.dataset.nc; renderNews(); return; }
    if (e.target.closest('[data-news-refresh]') || e.target.closest('#news-refresh')) { loadNews(true); return; }
    if (e.target.closest('#notif-enable')) { Notify.enable(); return; }
    if (e.target.closest('#notif-test')) { Notify.test(); return; }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'region-sel') { S.newsRegion = e.target.value; store.set('settings', S); Notify.sync(); renderNews(); }
  });
  let qt;
  $('#news-search').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { News.q = e.target.value.trim(); renderNews(); }, 200); });
  // keep the news fresh while the page is open
  setInterval(() => { if (!document.hidden && state.tab === 'news') loadNews(true); }, 5 * 60000);
}

// ── Notifications ─────────────────────────────────────
// Phone app: the native side does all checking and notifying (also in the background); the page just
// tells it the user's preferences and home location. Website: the page checks every 5 minutes while
// it is open (tab can be in the background), and an installed PWA also checks via periodic background sync.
const Notify = {
  nativePerm: null,
  stateKey: new Request(location.origin + '/__skypulse_state'),
  homePlace() {
    const p = state.place && state.place.current ? state.place : store.get('homePlace');
    return p ? { lat: p.lat, lon: p.lon, name: p.city ? (p.area || p.city) : (p.name || '') } : null;
  },
  config() {
    return { prefs: { alertNews: S.alertNews, alertRegional: S.alertRegional, alertMarkets: S.alertMarkets, alertWeather: S.alertWeather }, region: newsRegion(), place: Notify.homePlace() };
  },
  supported() { return !IN_APP && 'Notification' in window && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'); },
  // website state lives in Cache Storage so the service worker can read it too
  async load() { try { const c = await caches.open('skypulse-state'); const r = await c.match(Notify.stateKey); return r ? r.json() : null; } catch (e) { return null; } },
  async save(st) { try { const c = await caches.open('skypulse-state'); await c.put(Notify.stateKey, new Response(JSON.stringify(st), { headers: { 'content-type': 'application/json' } })); } catch (e) { /* no cache storage */ } },
  async sync() {
    if (state.place && state.place.current) store.set('homePlace', state.place);
    if (IN_APP) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'config', ...Notify.config() })); return; }
    if (!('caches' in window)) return;
    const st = (await Notify.load()) || {};
    await Notify.save(Object.assign(st, Notify.config()));
  },
  async show(n) {
    const opts = { body: n.body, tag: n.id, icon: 'icon.png', badge: 'icon.png', data: { url: n.url || '' }, requireInteraction: n.level === 'critical' };
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) return reg.showNotification(n.title, opts);
    const note = new Notification(n.title, opts);
    note.onclick = () => { window.focus(); if (n.url) window.open(n.url, '_blank', 'noopener'); };
  },
  async run(wx) {
    if (IN_APP || !Notify.supported() || Notification.permission !== 'granted') return;
    await Notify.sync();
    const useWx = wx && state.place && state.place.current ? wx : null;
    await AlertCore.check({ fetchJSON: (u) => getJSON(u), load: Notify.load, save: Notify.save, notify: Notify.show }, { feedUrl: FEED, wx: useWx });
  },
  async registerSW() {
    if (IN_APP || !('serviceWorker' in navigator)) return null;
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if ('periodicSync' in reg) {
        try {
          const perm = await navigator.permissions.query({ name: 'periodic-background-sync' });
          if (perm.state === 'granted') await reg.periodicSync.register('skypulse-alerts', { minInterval: 15 * 60000 });
        } catch (e) { /* only available for installed PWAs */ }
      }
      return reg;
    } catch (e) { return null; }
  },
  async enable() {
    if (IN_APP) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'requestPermission' })); return; }
    if (!('Notification' in window)) { toast('This browser does not support notifications'); return; }
    const p = await Notification.requestPermission();
    if (p === 'granted') { await Notify.registerSW(); await Notify.run(state.wx); toast('Notifications on — you’ll get breaking news and severe weather alerts'); }
    else toast('Notifications are blocked. Allow them in the browser’s site settings.');
    renderNotifSettings();
  },
  async test() {
    const n = { id: 'test-' + Date.now(), title: '🔔 SkyPulse test alert', body: 'Notifications are working. You will be alerted about breaking news and severe weather.', url: '', level: 'high' };
    if (IN_APP) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'test' })); return; }
    if (Notification.permission !== 'granted') { await Notify.enable(); return; }
    await Notify.show(n);
  },
  status() {
    if (IN_APP) return Notify.nativePerm === 'granted' ? 'on' : Notify.nativePerm === 'denied' ? 'blocked' : 'off';
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'blocked' : 'off';
  },
};
// called by the native app (injected JS) with { perm }
window.__skypulseNative = (msg) => { if (msg && msg.perm) { Notify.nativePerm = msg.perm; renderNotifSettings(); } };

function renderNotifSettings() {
  const el = $('#notif-rows'); if (!el) return;
  const st = Notify.status();
  const text = { on: '✅ On', off: 'Off', blocked: '⛔ Blocked', unsupported: 'Not supported here' }[st];
  const note = IN_APP
    ? 'The app checks for breaking news and severe weather about every 15 minutes, even when it is closed. Android may delay checks when the battery saver is on.'
    : 'You get alerts while this site is open in a browser tab (it can be in the background). Install the site as an app (browser menu → Install) so Chrome/Edge can also check when it is closed.';
  const blocked = IN_APP
    ? 'Notifications are turned off for this app. Open Android Settings → Apps → WeatherAtMyLocation → Notifications to allow them.'
    : 'Notifications are blocked for this site. Click the icon left of the address bar → Site settings → Notifications → Allow, then reload.';
  const btn = st === 'off' ? '<button class="seg-btn" id="notif-enable">Turn on notifications</button>'
    : st === 'on' ? '<button class="seg-btn" id="notif-test">Send a test alert</button>' : '';
  el.innerHTML = `<div class="set-row"><label>${IN_APP ? 'App notifications' : 'Browser notifications'}</label><span class="muted">${text}</span></div>
    ${btn ? `<div class="set-row">${btn}</div>` : ''}
    <p class="card-note" style="margin:0 0 6px">${st === 'blocked' ? blocked : note}</p>
    <div id="ntfy-rows"></div>`;
  renderNtfy();
}

// Instant server push via ntfy.sh: arrives within seconds, even with the app/browser closed.
function renderNtfy() {
  const el = $('#ntfy-rows'); if (!el) return;
  const topic = News.data && News.data.push && News.data.push.ntfy;
  if (!topic) { if (!News.data) loadNews().then(renderNtfy); el.innerHTML = ''; return; }
  const region = newsRegion();
  const link = (t, label) => `<a class="seg-btn ntfy-link" href="https://ntfy.sh/${encodeURIComponent(t)}" target="_blank" rel="noopener">${label}</a>`;
  el.innerHTML = `<div class="set-row"><label>Instant push (ntfy)</label><span class="muted">free · no account</span></div>
    <p class="card-note" style="margin:0 0 8px">Breaking news is pushed within seconds of being detected, even when ${IN_APP ? 'the app is' : 'the browser is'} closed.
    ${IN_APP ? 'Install the free <b>ntfy</b> app from the Play Store, tap <b>+</b> and subscribe to the topic names below.' : 'Open a link, click <b>Subscribe</b> and allow notifications. On a phone, use the free ntfy app with the same topic names.'}</p>
    <div class="ntfy-topics">
      <div><span class="muted">India &amp; world:</span> <code>${esc(topic)}</code></div>
      ${region ? `<div><span class="muted">${esc(regionName(region))}:</span> <code>${esc(topic + '-' + region)}</code></div>` : ''}
    </div>
    <div class="set-row" style="gap:8px;border:none">${link(topic, 'Subscribe: India &amp; world')}${region ? link(topic + '-' + region, 'Subscribe: ' + esc(regionName(region))) : ''}</div>`;
}

function renderNotifBanner() {
  const el = $('#notif-banner'); if (!el) return;
  const st = Notify.status();
  el.innerHTML = st === 'off' && (IN_APP || Notify.supported())
    ? '<div class="card notif-cta"><div><b>Get timely alerts</b><div class="muted" style="font-size:.8rem">Breaking news, big market moves and severe weather at your location.</div></div><button class="seg-btn" id="notif-enable">Turn on</button></div>'
    : '';
}

const NewsUI = {
  show() { loadNews(); renderNotifBanner(); },
  init() {
    wireNews();
    if (!IN_APP && 'Notification' in window && Notification.permission === 'granted') Notify.registerSW();
    if (!IN_APP) setInterval(() => Notify.run(), 5 * 60000);
    Notify.sync();
  },
  // after every weather load: keep the home place current and check for alerts (website)
  afterWeather(wx) { Notify.sync().then(() => Notify.run(wx)); },
  renderSettings: renderNotifSettings,
  sync: () => Notify.sync(),
};
NewsUI.init();
