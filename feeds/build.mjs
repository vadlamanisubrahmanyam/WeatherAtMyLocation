#!/usr/bin/env node
/**
 * SkyPulse news builder.
 *
 * Runs in GitHub Actions every 15 minutes (see .github/workflows/site.yml). It pulls
 * Google News and publisher RSS feeds plus market quotes, sorts the stories into
 * sections and categories, picks out important stories as alerts, and writes:
 *
 *   <out>/news.json              top / national / international + every category + markets
 *   <out>/regional/<slug>.json   news for each Indian state and union territory
 *   <out>/alerts.json            important-news alerts (small; polled by the phone and the website)
 *
 * Usage:  node feeds/build.mjs [outDir]      (default: site/data)
 * Env:    PREV_URL     base URL of the previously published data (news-data branch), to read the last alerts.json
 *         NTFY_TOPIC   ntfy.sh topic for instant push (national alerts → topic, state alerts → topic-<state>)
 *
 * No dependencies — Node 20+ only.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'site/data');
const PREV_URL = (process.env.PREV_URL || '').replace(/\/?$/, '/');
const NTFY_TOPIC = (process.env.NTFY_TOPIC || '').trim();
const NOW = Date.now();
const HOUR = 3600e3;
const UA = 'Mozilla/5.0 (compatible; SkyPulseNews/3.0; +https://github.com)';

// ── Sources ─────────────────────────────────────────────────────────
const GN = 'hl=en-IN&gl=IN&ceid=IN:en';
const gnTop = () => `https://news.google.com/rss?${GN}`;
const gnTopic = (t) => `https://news.google.com/rss/headlines/section/topic/${t}?${GN}`;
const gnSearch = (q, when = '1d') => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:${when}`)}&${GN}`;

/** Sections shown in the app. `cat` = category given to every story from that section. */
const SECTIONS = {
  top: { cat: null, src: [gnTop(), 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms', 'https://feeds.feedburner.com/ndtvnews-top-stories'] },
  national: { cat: null, src: [gnTopic('NATION'), 'https://www.thehindu.com/news/national/feeder/default.rss'] },
  international: { cat: null, src: [gnTopic('WORLD'), 'https://www.thehindu.com/news/international/feeder/default.rss', 'https://feeds.bbci.co.uk/news/world/rss.xml'] },
  politics: { cat: 'politics', src: [gnSearch('India politics OR election OR parliament OR "chief minister"'), 'https://indianexpress.com/section/political-pulse/feed/'] },
  markets: { cat: 'markets', src: [gnSearch('Sensex OR Nifty OR "stock market" OR "share market"'), 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms', 'https://www.livemint.com/rss/markets'] },
  business: { cat: 'business', src: [gnTopic('BUSINESS'), 'https://www.thehindu.com/business/feeder/default.rss'] },
  sports: { cat: 'sports', src: [gnTopic('SPORTS'), 'https://www.espncricinfo.com/rss/content/story/feeds/0.xml', 'https://www.thehindu.com/sport/feeder/default.rss'] },
  tech: { cat: 'tech', src: [gnTopic('TECHNOLOGY')] },
  entertainment: { cat: 'entertainment', src: [gnTopic('ENTERTAINMENT')] },
  health: { cat: 'health', src: [gnTopic('HEALTH')] },
  science: { cat: 'science', src: [gnTopic('SCIENCE')] },
};

/** Indian states and union territories, with a few big cities to widen the search. */
const REGIONS = [
  ['Andhra Pradesh', 'Visakhapatnam OR Vijayawada OR Amaravati'], ['Arunachal Pradesh', 'Itanagar'], ['Assam', 'Guwahati'],
  ['Bihar', 'Patna'], ['Chhattisgarh', 'Raipur'], ['Goa', 'Panaji'], ['Gujarat', 'Ahmedabad OR Surat'], ['Haryana', 'Gurugram'],
  ['Himachal Pradesh', 'Shimla'], ['Jharkhand', 'Ranchi'], ['Karnataka', 'Bengaluru'], ['Kerala', 'Kochi OR Thiruvananthapuram'],
  ['Madhya Pradesh', 'Bhopal OR Indore'], ['Maharashtra', 'Mumbai OR Pune'], ['Manipur', 'Imphal'], ['Meghalaya', 'Shillong'],
  ['Mizoram', 'Aizawl'], ['Nagaland', 'Kohima'], ['Odisha', 'Bhubaneswar'], ['Punjab', 'Ludhiana OR Amritsar'],
  ['Rajasthan', 'Jaipur'], ['Sikkim', 'Gangtok'], ['Tamil Nadu', 'Chennai OR Coimbatore'], ['Telangana', 'Hyderabad'],
  ['Tripura', 'Agartala'], ['Uttar Pradesh', 'Lucknow OR Noida'], ['Uttarakhand', 'Dehradun'], ['West Bengal', 'Kolkata'],
  ['Delhi', 'New Delhi'], ['Jammu and Kashmir', 'Srinagar OR Jammu'], ['Ladakh', 'Leh'], ['Chandigarh', ''],
  ['Puducherry', ''], ['Andaman and Nicobar Islands', 'Port Blair'], ['Lakshadweep', ''],
  ['Dadra and Nagar Haveli and Daman and Diu', 'Daman OR Silvassa'],
];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const MARKETS = [
  ['^NSEI', 'Nifty 50'], ['^BSESN', 'Sensex'], ['^NSEBANK', 'Bank Nifty'], ['INR=X', 'USD/INR'],
  ['^GSPC', 'S&P 500'], ['^IXIC', 'Nasdaq'], ['^DJI', 'Dow Jones'], ['GC=F', 'Gold'], ['BZ=F', 'Brent crude'], ['BTC-USD', 'Bitcoin'],
];

// ── Category detection (for stories from mixed feeds) ────────────────
const CAT_RULES = [
  ['markets', /\b(sensex|nifty|stock market|share market|shares? (rise|fall|jump|slump|surge)|stocks?\b|ipo|bse|nse|dalal street|mutual fund|rupee (falls|rises|hits|closes)|market cap|bitcoin|crypto|fii|dii)/i],
  ['politics', /\b(bjp|congress|aap|tmc|dmk|aiadmk|brs|tdp|ysrcp|jd\(u\)|rjd|sp|bsp|shiv sena|ncp|cpi\(m\)|modi|rahul gandhi|amit shah|kharge|election|polls?|parliament|lok sabha|rajya sabha|assembly|minister|cm\b|chief minister|mla|mp\b|governor|cabinet|opposition|by-?poll|campaign|president|prime minister|senate|congressman|trump|government)\b/i],
  ['sports', /\b(cricket|ipl|t20|odi|test match|bcci|kohli|rohit|football|fifa|isl|hockey|tennis|badminton|olympic|chess|kabaddi|f1|formula 1|wicket|innings|century|grand slam|wimbledon|world cup|medal|tournament|league|cup final)\b/i],
  ['business', /\b(rbi|repo rate|gdp|inflation|economy|budget|gst|tax|bank|startup|funding|revenue|profit|quarterly results|q[1-4] results|merger|acquisition|ceo|company|industry|exports?|imports?|tariff|oil prices?)\b/i],
  ['tech', /\b(ai\b|artificial intelligence|smartphone|iphone|android|google|apple|microsoft|openai|chip|semiconductor|5g|app\b|software|cyber|data breach|launch(es|ed)? .*phone|isro|spacex|satellite)\b/i],
  ['entertainment', /\b(film|movie|box office|actor|actress|bollywood|tollywood|kollywood|ott|netflix|trailer|song|album|celebrity|director|series|web series|oscar|award show)\b/i],
  ['health', /\b(health|hospital|doctor|disease|virus|covid|dengue|malaria|vaccine|cancer|outbreak|aiims|who\b|medical|patients?)\b/i],
  ['weather', /\b(rain|monsoon|cyclone|imd|heatwave|heat wave|cold wave|flood|storm|weather|temperature|snowfall|landslide|thunderstorm)\b/i],
  ['crime', /\b(police|arrested|murder|killed|robbery|fraud|scam|court|verdict|cbi|ed\b|raid|accused|custody|bail|rape|assault|smuggl)\b/i],
  ['science', /\b(scientists?|study finds|research|nasa|space|planet|asteroid|fossil|climate)\b/i],
];
function categorize(title, fallback) {
  for (const [c, re] of CAT_RULES) if (re.test(title)) return c;
  return fallback || 'general';
}

// ── Importance scoring (for alerts) ─────────────────────────────────
// Deliberately strict: single accidents or deaths are not alerts; mass-casualty events,
// disasters, big political moments and big market moves are.
const IMPORTANT = [
  [4, /\b(tsunami|cyclone|landfall|terror(ist)? attack|bomb blast|serial blasts?|plane crash|air crash|derail(ed|ment)|stampede|curfew|state of emergency|martial law|war (breaks|declared)|declares war|missile strike|airstrikes?|military coup|assassinat\w*)\b/i],
  [3, /\b(sworn in|takes oath|election results?|wins? (the )?(election|polls)|landslide (win|victory)|repo rate|union budget|budget 20\d\d|lockdown|evacuat\w+|red alert|flash floods?|cloudburst|ceasefire|impeach\w*|hung assembly|no-confidence)\b/i],
  [2, /\b(breaking|verdict|supreme court|record high|all-time high|world cup|wins? (the )?(final|title|gold)|historic)\b/i],
];
const LEADER = /\b(pm|prime minister|chief minister|cm|union minister|minister|governor|president|chief justice|rbi governor|ceo|chairman|speaker)\b/i;
function importance(title) {
  let s = 0;
  for (const [w, re] of IMPORTANT) if (re.test(title)) s = Math.max(s, w);
  // earthquakes: only magnitude 5+ (or no magnitude given and described as strong/major/deadly)
  const eq = title.match(/\b(earthquake|quake|tremors?)\b/i);
  if (eq) {
    const mag = title.match(/(?:magnitude|m)\s*(\d(?:\.\d)?)|(\d(?:\.\d)?)[\s-]*magnitude/i);
    const m = mag ? parseFloat(mag[1] || mag[2]) : NaN;
    if (m >= 6) s = Math.max(s, 5); else if (m >= 5) s = Math.max(s, 4); else if (!mag && /\b(strong|major|massive|deadly|powerful)\b/i.test(title)) s = Math.max(s, 4);
  }
  // mass casualty: "26 killed", "at least 12 dead", "death toll rises to 40"
  const cas = title.match(/\b(\d{1,5})\s+(?:people\s+|persons\s+)?(?:killed|dead|died|die|feared dead|lose lives|perish(?:ed)?)\b/i) || title.match(/death toll (?:rises |climbs |reaches )?(?:to )?(\d{1,5})/i);
  if (cas) { const n = +cas[1]; if (n >= 20) s = Math.max(s, 5); else if (n >= 5) s = Math.max(s, 4); }
  if (/\b(explosion|blast)\b/i.test(title) && cas && +cas[1] >= 3) s = Math.max(s, 4);
  // resignations / arrests of leaders
  if (/\bresign(s|ed|ation)?\b|\barrested\b/i.test(title) && LEADER.test(title)) s = Math.max(s, 3);
  // big market moves described in headlines
  if (/\b(sensex|nifty|stock market|markets?)\b/i.test(title) && /\b(crash(es|ed)?|plunges?|tanks|bloodbath|soars?|skyrockets?|biggest (single-day )?(fall|gain|jump))\b/i.test(title)) s = Math.max(s, 3);
  // follow-up coverage of older events is not breaking news
  if (/\b(probe|inquiry|investigation|report finds|anniversary|years? (after|since|ago)|months? after|remembers?|recalls?|documentary|explained|explainer|opinion|editorial)\b/i.test(title)) s = Math.max(0, s - 2);
  return s;
}
const AlertTitle = (a) => (a.kind === 'market' ? '' : a.level === 'critical' ? 'BREAKING: ' : '') + a.title;
const words = (t) => new Set(norm(t).split(' ').filter((w) => w.length > 3));
function similar(a, b) { const A = words(a), B = words(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(1, Math.min(A.size, B.size)) >= 0.4; }

// ── Tiny RSS parser ─────────────────────────────────────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
      return ENT[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ').trim();
}
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };
function parseRSS(xml, feedUrl) {
  const isGN = feedUrl.includes('news.google.com');
  const host = (() => { try { return new URL(feedUrl).hostname.replace(/^www\.|^feeds\./, ''); } catch { return ''; } })();
  const fallbackSource = { 'thehindu.com': 'The Hindu', 'timesofindia.indiatimes.com': 'Times of India', 'feedburner.com': 'NDTV', 'bbci.co.uk': 'BBC News',
    'economictimes.indiatimes.com': 'Economic Times', 'livemint.com': 'Mint', 'indianexpress.com': 'Indian Express', 'espncricinfo.com': 'ESPNcricinfo' }[host] || host;
  const items = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const it = m[0];
    let title = decode(tag(it, 'title'));
    let source = decode(tag(it, 'source')) || fallbackSource;
    if (isGN) {
      const k = title.lastIndexOf(' - ');
      if (k > 0) { source = source || title.slice(k + 3); title = title.slice(0, k); }
    }
    const link = decode(tag(it, 'link')) || decode(tag(it, 'guid'));
    const p = Date.parse(decode(tag(it, 'pubDate')) || decode(tag(it, 'dc:date')));
    if (!title || title.length < 20 || / on TradingView\b|\bfor sale (at|in)\b/i.test(title) || !link || !/^https?:/i.test(link)) continue;
    const img = (it.match(/<media:(?:content|thumbnail)[^>]*url="([^"]+)"/i) || it.match(/<enclosure[^>]*url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i) || [])[1];
    const desc = isGN ? '' : decode(tag(it, 'description')).slice(0, 220);
    items.push({ t: title, s: source, u: link, p: Number.isFinite(p) ? Math.min(p, NOW) : NOW, d: desc || undefined, img: img ? img.replace(/&amp;/g, '&') : undefined });
  }
  return items;
}

async function fetchText(url, ms = 20000) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(ms) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      if (attempt === 1) throw e;
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
}
const failures = [];
async function feed(url) {
  try { return parseRSS(await fetchText(url), url); } catch (e) { failures.push(`${url} — ${e.message}`); return []; }
}

/** Run async jobs with limited concurrency (be gentle with Google News). */
async function pool(jobs, n = 6) {
  const out = new Array(jobs.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); } }));
  return out;
}

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

/** Merge, dedupe, keep recent, sort newest first. */
function finish(lists, { cat, maxAgeH = 48, cap = 40 }) {
  const seen = new Map();
  for (const it of lists.flat()) {
    if (NOW - it.p > maxAgeH * HOUR) continue;
    const k = norm(it.t);
    const prev = seen.get(k);
    if (prev) { prev.n = (prev.n || 1) + 1; if (!prev.img && it.img) prev.img = it.img; if (!prev.d && it.d) prev.d = it.d; continue; }
    seen.set(k, { id: hash(k), ...it, c: cat || categorize(it.t) });
  }
  return [...seen.values()].sort((a, b) => b.p - a.p).slice(0, cap);
}

// ── Markets ─────────────────────────────────────────────────────────
async function quote([sym, name]) {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=15m`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    const res = j.chart.result[0], m = res.meta;
    const prev = m.chartPreviousClose ?? m.previousClose;
    const price = m.regularMarketPrice;
    const series = (res.indicators.quote[0].close || []).filter((v) => v != null).map((v) => +v.toFixed(2));
    return { sym, name, price, prev, chg: +(price - prev).toFixed(2), pct: +(((price - prev) / prev) * 100).toFixed(2), cur: m.currency, at: (m.regularMarketTime || 0) * 1000, series };
  } catch (e) { failures.push(`quote ${sym} — ${e.message}`); return null; }
}

// ── Main ────────────────────────────────────────────────────────────
async function main() {
  fs.mkdirSync(path.join(OUT, 'regional'), { recursive: true });

  // 1. Sections
  const secNames = Object.keys(SECTIONS);
  const secLists = await pool(secNames.map((k) => async () => (await pool(SECTIONS[k].src.map((u) => () => feed(u)), 3))));
  const sections = {};
  secNames.forEach((k, i) => { sections[k] = finish(secLists[i], { cat: SECTIONS[k].cat }); });

  // 2. Regions
  const regionLists = await pool(REGIONS.map(([name, extra]) => async () => {
    const q = extra ? `"${name}" OR ${extra}` : `"${name}"`;
    return finish([await feed(gnSearch(q, '2d'))], { maxAgeH: 72, cap: 30 });
  }), 5);

  // 3. Markets
  const markets = (await pool(MARKETS.map((m) => () => quote(m)), 5)).filter(Boolean);

  // 4. Alerts
  const fresh = (it, h = 4) => NOW - it.p < h * HOUR;
  const topKeys = new Set(sections.top.map((it) => norm(it.t)));
  const candidates = [];
  for (const k of ['top', 'national', 'international', 'politics', 'markets', 'sports']) {
    for (const it of sections[k]) {
      if (!fresh(it)) continue;
      const base = importance(it.t);
      if (!base) continue;
      const score = base + (topKeys.has(norm(it.t)) ? 1 : 0) + ((it.n || 1) > 1 ? 1 : 0);
      if (score >= 4) candidates.push({ id: 'n-' + it.id, kind: 'news', level: score >= 6 ? 'critical' : 'high', scope: k === 'international' ? 'international' : 'national',
        cat: it.c, title: it.t, body: it.s, url: it.u, p: it.p, score });
    }
  }
  REGIONS.forEach(([name], i) => {
    for (const it of regionLists[i]) {
      if (!fresh(it, 3)) continue;
      const s = importance(it.t);
      if (s >= 4) candidates.push({ id: 'r-' + it.id, kind: 'news', level: s >= 4 ? 'critical' : 'high', scope: 'regional', region: slug(name),
        cat: it.c, title: it.t, body: `${name} · ${it.s}`, url: it.u, p: it.p, score: s });
    }
  });
  const ist = new Date(NOW + 5.5 * HOUR).toISOString().slice(0, 10);
  for (const q of markets.filter((q) => ['^NSEI', '^BSESN'].includes(q.sym))) {
    const a = Math.abs(q.pct);
    if (a >= 1.5 && NOW - q.at < 3 * HOUR) {
      const step = a >= 3 ? 3 : a >= 2 ? 2 : 1.5;
      candidates.push({ id: `m-${q.sym}-${ist}-${q.pct > 0 ? 'u' : 'd'}${step}`, kind: 'market', level: a >= 3 ? 'critical' : 'high', scope: 'national', cat: 'markets',
        title: `${q.name} ${q.pct > 0 ? 'up' : 'down'} ${a.toFixed(2)}% today`, body: `${q.name} at ${q.price.toLocaleString('en-IN')} (${q.chg > 0 ? '+' : ''}${q.chg.toLocaleString('en-IN')})`,
        url: 'https://www.google.com/finance/quote/NIFTY_50:INDEXNSE', p: q.at, score: 5 });
    }
  }

  // Merge with the alerts already published, so each alert keeps its first-seen time and is only "new" once.
  let prev = [];
  if (PREV_URL !== '/') {
    try { prev = JSON.parse(await fetchText(PREV_URL + 'data/alerts.json', 10000)).alerts || []; } catch (e) { console.log('No previous alerts.json:', e.message); }
  }
  const prevIds = new Set(prev.map((a) => a.id));
  const known = prev.map((a) => a.title);
  const added = [];
  // best first; at most 5 new national/international and 1 per region per run, so a busy news day doesn't spam
  candidates.sort((a, b) => b.score - a.score || b.p - a.p);
  let nationalAdded = 0; const perRegion = {};
  for (const c of candidates) {
    if (prevIds.has(c.id) || known.some((t) => similar(t, c.title))) continue; // same story from another outlet
    if (c.scope === 'regional') { if ((perRegion[c.region] = (perRegion[c.region] || 0) + 1) > 1) continue; }
    else if (++nationalAdded > 5) continue;
    known.push(c.title);
    const { score, ...a } = c;
    added.push({ ...a, first: NOW });
  }
  const alerts = added.concat(prev).filter((a) => NOW - (a.first || a.p) < 48 * HOUR).slice(0, 120);

  // 5. Write
  const write = (f, obj) => fs.writeFileSync(path.join(OUT, f), JSON.stringify(obj));
  const regionsIndex = REGIONS.map(([name], i) => ({ slug: slug(name), name, count: regionLists[i].length }));
  write('news.json', { updated: NOW, sections, markets, regions: regionsIndex, push: NTFY_TOPIC ? { ntfy: NTFY_TOPIC } : null });
  REGIONS.forEach(([name], i) => write(`regional/${slug(name)}.json`, { updated: NOW, region: name, slug: slug(name), items: regionLists[i] }));
  write('alerts.json', { updated: NOW, alerts });

  console.log(`Sections: ${secNames.map((k) => `${k}=${sections[k].length}`).join(' ')}`);
  console.log(`Regions: ${regionsIndex.filter((r) => r.count).length}/${REGIONS.length} with news · Markets: ${markets.length}/${MARKETS.length}`);
  console.log(`Alerts: ${added.length} new, ${alerts.length} total`);
  added.forEach((a) => console.log(`  + [${a.level}/${a.scope}${a.region ? ':' + a.region : ''}] ${a.title}`));
  if (failures.length) console.log(`Failed sources (${failures.length}):\n  ` + failures.join('\n  '));

  // 6. Instant push through ntfy.sh (phone app / desktop browser, works with everything closed).
  //    National + world + market alerts go to <topic>; each state's alerts go to <topic>-<state-slug>.
  if (NTFY_TOPIC && prev.length) { // skip on the very first run so an empty history doesn't flood the topic
    for (const a of added) {
      const topic = a.scope === 'regional' ? `${NTFY_TOPIC}-${a.region}` : NTFY_TOPIC;
      try {
        const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ topic, title: AlertTitle(a), message: a.body || ' ', click: a.url, priority: a.level === 'critical' ? 5 : 4,
            tags: [a.kind === 'market' ? 'chart_with_upwards_trend' : a.scope === 'regional' ? 'round_pushpin' : 'newspaper'] }) });
        if (!r.ok) console.log(`ntfy ${topic}: HTTP ${r.status}`);
      } catch (e) { console.log('ntfy failed:', e.message); }
    }
  }
  if (!sections.top.length && !sections.national.length) { console.error('No news at all — failing so the old site stays up.'); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
