/* SkyPulse alert core — shared by the web page, the website's service worker (importScripts)
 * and the Android app's background task (require from App.tsx). Plain ES2017, no DOM. */
(function (root) {
  'use strict';

  /** Where the news data is published (news-data branch, written by .github/workflows/site.yml). Change if the repo moves. */
  var FEED_URL = 'https://raw.githubusercontent.com/vadlamanisubrahmanyam/WeatherAtMyLocation/news-data/';
  var HOUR = 3600e3;

  var DEFAULT_PREFS = { alertNews: 'on', alertRegional: 'on', alertMarkets: 'on', alertWeather: 'on' };

  var REGIONS = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
    'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
    'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir',
    'Ladakh', 'Chandigarh', 'Puducherry', 'Andaman and Nicobar Islands', 'Lakshadweep', 'Dadra and Nagar Haveli and Daman and Diu'];
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  /** Indian state/UT slug for a place, or '' outside India. */
  function regionFor(place) {
    if (!place) return '';
    var country = String(place.country || '').toLowerCase();
    var st = String(place.state || place.admin || '').toLowerCase().replace(/&/g, 'and');
    if (country && country.indexOf('india') < 0) return '';
    if (!st) return '';
    if (/orissa/.test(st)) st = 'odisha';
    if (/pondicherry/.test(st)) st = 'puducherry';
    // longest name first so "Andhra Pradesh" never matches "Pradesh" of another state
    var sorted = REGIONS.slice().sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < sorted.length; i++) if (st.indexOf(sorted[i].toLowerCase()) >= 0) return slug(sorted[i]);
    if (/daman|diu|dadra|nagar haveli/.test(st)) return slug(REGIONS[35]);
    return '';
  }

  /** News alerts the user should get, given their prefs and region; newest first. */
  function pickNews(alerts, prefs, region, maxAgeH) {
    prefs = prefs || DEFAULT_PREFS;
    var now = Date.now();
    return (alerts || []).filter(function (a) {
      if (now - (a.first || a.p) > (maxAgeH || 6) * HOUR) return false;
      if (a.kind === 'market') return prefs.alertMarkets !== 'off';
      if (a.scope === 'regional') return prefs.alertRegional !== 'off' && !!region && a.region === region;
      return prefs.alertNews !== 'off';
    }).sort(function (a, b) { return (b.first || b.p) - (a.first || a.p); });
  }

  /** Small forecast request used by the background checks. */
  function weatherURL(lat, lon) {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + (+lat).toFixed(3) + '&longitude=' + (+lon).toFixed(3) +
      '&hourly=weather_code,precipitation,snowfall,wind_gusts_10m,apparent_temperature,visibility,cape&forecast_days=2&timezone=auto';
  }

  /**
   * Critical / severe weather in the next 24 h, from an Open-Meteo forecast with the hourly
   * fields above (the full forecast used by the app has them too). Same thresholds as the
   * Today tab's alerts, but only the serious ones — these become phone/desktop notifications.
   * Returns [{ id, level, icon, title, body }]. Ids are stable per place, hazard and day,
   * so each hazard notifies at most once a day.
   */
  function severeWeather(wx, placeName) {
    var h = wx && wx.hourly; if (!h || !h.time) return [];
    var nowLocal = new Date(Date.now() + (wx.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13);
    var i = 0; while (i < h.time.length - 1 && h.time[i].slice(0, 13) < nowLocal) i++;
    var end = Math.min(i + 24, h.time.length);
    function arr(k) { return (h[k] || []).slice(i, end).map(function (v) { return v == null ? NaN : v; }); }
    function maxOf(a) { var m = -Infinity, at = 0; a.forEach(function (v, k) { if (v > m) { m = v; at = k; } }); return [m, at]; }
    function minOf(a) { var m = Infinity, at = 0; a.forEach(function (v, k) { if (v < m) { m = v; at = k; } }); return [m, at]; }
    function when(k) { var t = h.time[i + k]; return k === 0 ? 'now' : 'around ' + t.slice(11, 16) + (t.slice(0, 10) !== h.time[i].slice(0, 10) ? ' tomorrow' : ''); }
    var day = h.time[i].slice(0, 10);
    var where = placeName ? ' · ' + placeName : '';
    var key = (wx.latitude != null ? (+wx.latitude).toFixed(1) + ',' + (+wx.longitude).toFixed(1) : 'here') + '-' + day;
    var out = [];
    function add(id, level, icon, title, body) { out.push({ id: 'w-' + key + '-' + id, level: level, icon: icon, title: title + where, body: body }); }

    var codes = arr('weather_code'), cape = arr('cape'), pr = arr('precipitation');
    for (var k = 0; k < codes.length; k++) {
      if (codes[k] >= 95 || (cape[k] > 1500 && pr[k] > 1)) {
        add('storm', codes[k] >= 96 ? 'critical' : 'high', '⛈️', 'Thunderstorm warning', 'Storm risk ' + when(k) + '. Lightning and downpours' + (codes[k] >= 96 ? ' with hail' : '') + ' possible.');
        break;
      }
    }
    var g = maxOf(arr('wind_gusts_10m'));
    if (g[0] >= 90) add('wind', 'critical', '🌪️', 'Damaging wind gusts', 'Gusts to ' + Math.round(g[0]) + ' km/h ' + when(g[1]) + '. Secure loose objects.');
    else if (g[0] >= 70) add('wind', 'high', '💨', 'Strong wind gusts', 'Gusts to ' + Math.round(g[0]) + ' km/h ' + when(g[1]) + '.');
    var r1 = maxOf(pr), r24 = pr.reduce(function (a, b) { return a + (b > 0 ? b : 0); }, 0);
    if (r1[0] >= 15 || r24 >= 64) add('rain', 'critical', '🌊', 'Very heavy rain — flooding risk', Math.round(r24) + ' mm expected in 24 h, peak ' + Math.round(r1[0]) + ' mm/h ' + when(r1[1]) + '.');
    else if (r1[0] >= 7.5 || r24 >= 30) add('rain', 'high', '🌧️', 'Heavy rain', Math.round(r24) + ' mm expected in 24 h, peak ' + Math.round(r1[0]) + ' mm/h ' + when(r1[1]) + '.');
    var snow = arr('snowfall').reduce(function (a, b) { return a + (b > 0 ? b : 0); }, 0);
    if (snow >= 10) add('snow', 'high', '❄️', 'Heavy snowfall', Math.round(snow) + ' cm of snow expected in 24 h.');
    var heat = maxOf(arr('apparent_temperature'));
    if (heat[0] >= 46) add('heat', 'critical', '🥵', 'Extreme heat', 'Feels like ' + Math.round(heat[0]) + '°C ' + when(heat[1]) + '. Avoid the sun and drink water.');
    else if (heat[0] >= 42) add('heat', 'high', '🥵', 'Heat warning', 'Feels like ' + Math.round(heat[0]) + '°C ' + when(heat[1]) + '. Limit outdoor exertion.');
    var cold = minOf(arr('apparent_temperature'));
    if (cold[0] <= -20) add('cold', 'critical', '🥶', 'Extreme cold', 'Wind chill ' + Math.round(cold[0]) + '°C ' + when(cold[1]) + '.');
    var vis = minOf(arr('visibility'));
    if (vis[0] < 200) add('fog', 'high', '🌫️', 'Dense fog', 'Visibility down to ' + Math.round(vis[0]) + ' m ' + when(vis[1]) + '. Drive with care.');
    return out;
  }

  function newsTitle(a) {
    var icon = a.kind === 'market' ? '📈 ' : a.scope === 'regional' ? '📍 ' : a.level === 'critical' ? '🔴 ' : '📰 ';
    return icon + a.title;
  }

  /**
   * One alert check: fetch the published alerts (and, if a home place is known, the forecast),
   * notify anything not notified before, remember what was sent.
   *   env = { fetchJSON(url) → obj, load() → state|null, save(state), notify({id,title,body,url,level}) }
   *   opts = { feedUrl, wx (forecast already loaded — skips the weather fetch), max (default 3) }
   * state = { prefs, region, place: {lat, lon, name}, seen: [ids] } — the caller keeps prefs/region/place current.
   * On the very first check, current news is only recorded (no flood of old alerts); weather still notifies.
   */
  function check(env, opts) {
    opts = opts || {};
    var feedUrl = opts.feedUrl || FEED_URL;
    var max = opts.max || 3;
    var st, prefs, list = [];
    return Promise.resolve(env.load()).then(function (s) {
      st = s || {};
      prefs = Object.assign({}, DEFAULT_PREFS, st.prefs || {});
      return Promise.resolve(env.fetchJSON(feedUrl + 'data/alerts.json?t=' + Math.floor(Date.now() / 60000))).then(function (aj) {
        pickNews(aj && aj.alerts, prefs, st.region, 6).forEach(function (a) {
          list.push({ id: a.id, title: newsTitle(a), body: a.body || '', url: a.url, level: a.level, kind: 'news' });
        });
      }).catch(function () { /* offline or feed not published yet */ });
    }).then(function () {
      if (prefs.alertWeather === 'off' || !st.place || st.place.lat == null) return;
      var wxP = opts.wx ? Promise.resolve(opts.wx) : Promise.resolve(env.fetchJSON(weatherURL(st.place.lat, st.place.lon)));
      return wxP.then(function (wx) {
        severeWeather(wx, st.place.name).forEach(function (w) {
          list.push({ id: w.id, title: w.icon + ' ' + w.title, body: w.body, url: '', level: w.level, kind: 'weather' });
        });
      }).catch(function () { /* offline */ });
    }).then(function () {
      var firstRun = !st.seen;
      var seen = st.seen || [];
      var fresh = list.filter(function (n) { return seen.indexOf(n.id) < 0; });
      // First check: don't replay every older alert — send weather plus the single latest news alert,
      // so a fresh install shows straight away that alerts work.
      var send = firstRun ? fresh.filter(function (n) { return n.kind === 'weather'; }).concat(fresh.filter(function (n) { return n.kind === 'news'; }).slice(0, 1)) : fresh;
      // weather first, then critical news
      send.sort(function (a, b) { return (a.kind === 'weather' ? 0 : 1) - (b.kind === 'weather' ? 0 : 1) || (a.level === 'critical' ? 0 : 1) - (b.level === 'critical' ? 0 : 1); });
      var extra = Math.max(0, send.length - max);
      send = send.slice(0, max);
      if (extra && send.length) send[send.length - 1] = Object.assign({}, send[send.length - 1], { body: send[send.length - 1].body + '  (+' + extra + ' more in SkyPulse)' });
      return send.reduce(function (p, n) { return p.then(function () { return env.notify(n); }).catch(function () {}); }, Promise.resolve()).then(function () {
        fresh.forEach(function (n) { seen.push(n.id); });
        st.seen = seen.slice(-400);
        st.lastCheck = Date.now();
        return env.save(st);
      }).then(function () { return send; });
    });
  }

  var api = { FEED_URL: FEED_URL, DEFAULT_PREFS: DEFAULT_PREFS, REGIONS: REGIONS, slug: slug, regionFor: regionFor, pickNews: pickNews, weatherURL: weatherURL, severeWeather: severeWeather, newsTitle: newsTitle, check: check };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AlertCore = api;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
