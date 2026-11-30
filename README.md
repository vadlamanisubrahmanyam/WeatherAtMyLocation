# WeatherAtMyLocation — SkyPulse News & Weather

Live news, stock markets and weather, with alerts on your phone and desktop.
Android app (Expo WebView) + website (GitHub Pages) • Developed by Subrahmanyam

---

## What's new in v3.0 — News & alerts

**News tab** (app and website)
- **Top**, **My state** (regional news for your Indian state or UT, detected from your location or picked by hand), **India** (national) and **World** (international) feeds
- Categories: **Politics, Stock market, Business, Sports, Tech, Entertainment, Health, Science, Weather, Crime**. Every story is tagged with one
- **Markets strip**: Nifty 50, Sensex, Bank Nifty, USD/INR, S&P 500, Nasdaq, Dow, Gold, Brent crude and Bitcoin, with today's change and an intraday sparkline
- **Important now**: the breaking stories that triggered alerts in the last 24 hours
- Search box; tap a story to open it on the publisher's site
- New stories every 15 minutes from Google News, The Hindu, Times of India, NDTV, BBC, Indian Express, Economic Times, Mint and ESPNcricinfo

**Timely alerts** (Settings → Alerts; each type can be switched off)
- 🔴 **Breaking news** in India and the world: disasters, mass-casualty events, major political events (results, resignations, swearing-in) and RBI or budget decisions. Single local incidents are filtered out
- 📍 **Major news in your state**
- 📈 **Big stock market moves**: Nifty or Sensex moving 1.5% or more in a day
- ⛈️ **Severe weather at your location**: thunderstorms, very heavy rain or flooding risk, damaging gusts, extreme heat or cold, dense fog. Each hazard alerts once a day

**How alerts reach you**
| Where | How |
|---|---|
| Android phone | The app checks about every 15 minutes **even when it is closed** (background task) and posts a notification. Tap it to open the story |
| Laptop/desktop | The website notifies you while it's open in a browser tab, which can be in the background. If you install it as an app (Chrome/Edge: ⋮ → Install), Chrome/Edge can also check while it's closed |
| Optional, any device | Push via [ntfy](https://ntfy.sh), which works even with the browser closed (see "Optional: ntfy push" below) |

---

## Weather features (from v2.0)
Free, ad-free weather monitoring with no accounts or API keys. Feature set modelled on Windy, Ventusky, AccuWeather, Carrot and Meteoblue.

**Today**
- Opens at your GPS location. If GPS is unavailable it falls back to an approximate IP location, then to the last place you viewed
- Current conditions with a plain-language summary (warmer or cooler than yesterday, when rain starts, gusts, tomorrow)
- 15-minute precipitation nowcast for the next 3 hours ("rain starting in 20 min")
- 24-hour strip with sunrise and sunset markers
- 16 detail tiles: feels like, humidity and dew point comfort, wind and gusts with a compass arrow and Beaufort scale, 3-hour pressure trend, UV, visibility, low/mid/high cloud, rain chance, storm energy (CAPE and lifted index), wet-bulb heat stress, solar radiation and sunshine hours, freezing level, snow, evapotranspiration, soil temperature and moisture, daylight change
- Alerts: official National Weather Service alerts for US locations, plus alerts the app derives from the forecast (thunderstorms, gusts, heavy rain and flooding, snow, freezing rain, heat, wind chill, frost, fog, UV, unhealthy air)

**Forecast**
- 72-hour interactive charts (tap for values): temperature, feels like and dew point; rain chance; wind and gusts; humidity; pressure; cloud layers; UV; visibility
- 16-day forecast with temperature range bars and expandable day details
- Model comparison: ECMWF, GFS, ICON, GEM, JMA, UK Met Office and Météo-France side by side, with a model-agreement confidence badge on each day

**Map** (similar to Windy)
- Animated wind particles over model heatmaps for wind, gusts, temperature, rain, clouds, pressure and humidity, with a 48-hour time slider and play button
- Live rain radar loop (RainViewer) and daily true-colour satellite images for the past 7 days (NASA GIBS)
- The full Windy map embedded inside the app, with 11 overlays including waves, CAPE, snow and visibility
- Tap anywhere on Earth for the conditions at that point, then open its full forecast

**Air & Sky**
- US or European AQI with health advice and pollutant bars compared with WHO guidelines (PM2.5, PM10, NO₂, O₃, SO₂, CO, dust); 4-day AQI chart
- Pollen (Europe): grass, birch, alder, olive, ragweed, mugwort
- Sun: position arc, first and last light, golden and blue hours, astronomical dark
- Moon: phase, illumination, moonrise and moonset, next full and new moon
- Marine (for coastal places): waves, swell, sea temperature, sea state
- Activity outlook scores for running, cycling, stargazing, drying laundry, driving and picnics

**Places**: search for any place worldwide, save favourites, and see a world-cities list with live temperatures and local times.

**Settings**: °C/°F; km/h, mph, m/s, knots or Beaufort; hPa, inHg or mmHg; mm or inches; km or miles; 12- or 24-hour clock; US or EU AQI.

### Project layout
| Path | What |
|---|---|
| `web/` | The UI: `index.html`, `styles.css`, `app.js`, `map.js`, `charts.js` and `astro.js`. Open `web/index.html` through any local web server to develop in a browser |
| `web/news.js`, `web/alertcore.js` | News tab and notifications. `alertcore.js` holds the alert rules, shared by the page, the website's service worker (`web/sw.js`) and the phone's background task |
| `feeds/build.mjs` | News collector: run every 15 min by `.github/workflows/site.yml`. It writes `data/news.json`, `data/regional/<state>.json` and `data/alerts.json`, then publishes them with the website to GitHub Pages |
| `src/alerts.ts` | Android background task and notifications (expo-background-task + expo-notifications) |
| `scripts/embed-html.js` | Inlines `web/` into `src/weatherHtml.ts` (run `npm run embed` after editing `web/`; CI also runs it) |
| `App.tsx` | Expo WebView shell. It loads the inlined page and opens external links in the browser |

### Data sources (all free, no key)
Open-Meteo (forecast, models, air quality, marine, geocoding) · RainViewer (radar) · NASA GIBS (satellite) · Windy embed · Esri (basemap) · BigDataCloud / OpenStreetMap Nominatim (place names) · GeoJS (IP location fallback) · api.weather.gov (US alerts)

---

## Website & news feed setup (one-time, about 2 minutes)

The news data and the website are published to **GitHub Pages** by the **News feed & website** workflow. The Android app reads its news from there too, so do this once:

1. On GitHub open the repo → **Settings → Pages**
2. Under **Build and deployment → Source**, choose **GitHub Actions**
3. Go to **Actions → News feed & website → Run workflow** (after that it runs by itself every 15 minutes)
4. When it turns green, your website is at **https://vadlamanisubrahmanyam.github.io/WeatherAtMyLocation/**

On your laptop, open the site → ⚙ Settings → **Turn on notifications** → Allow. To get alerts while the browser window is closed, install it: Chrome/Edge ⋮ menu → **Install SkyPulse**.

Notes
- GitHub Actions schedules can run a few minutes late at busy times, so alerts usually arrive within 15–30 minutes of a story breaking
- GitHub pauses scheduled workflows in a repo with no commits for 60 days. If the news stops updating, open Actions and click **Enable workflow**
- If the repo is renamed or moved, update `FEED_URL` in `web/alertcore.js`

### Optional: ntfy push (alerts with the browser closed, on any device)
1. Pick a hard-to-guess topic name, e.g. `skypulse-` plus 10 random letters
2. Repo → **Settings → Secrets and variables → Actions → Variables → New variable**: name `NTFY_TOPIC`, value = your topic
3. Open https://ntfy.sh/app in your desktop browser, subscribe to the topic and allow notifications (or use the ntfy phone app)

Breaking national and world news and market alerts are then pushed to that topic as well.

### Test the news locally
```bash
npm run news                       # writes web/data/ (ignored by git)
python -m http.server 8765 -d web  # open http://localhost:8765
```

---

## One-time setup (Android APK)

### 1. Clone the repo
```bash
git clone https://github.com/subrahmanyam/WeatherAtMyLocation.git
cd WeatherAtMyLocation
```

### 2. Generate app icons
```bash
pip install Pillow
python3 generate_icons.py
```
This creates `assets/icon.png`, `assets/adaptive-icon.png`, and `assets/splash.png`.

### 3. Generate a release keystore (one-time)
```bash
keytool -genkeypair -v \
  -keystore release.keystore \
  -alias weatheratmylocation \
  -keyalg RSA -keysize 2048 \
  -validity 10000
```
Remember the passwords you set — you'll need them for the GitHub secrets below.

### 4. Base64-encode the keystore
```bash
# macOS / Linux
base64 -i release.keystore | pbcopy   # copies to clipboard (macOS)
base64 -i release.keystore            # print to terminal (Linux)
```

### 5. Add GitHub repository secrets
Go to **Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret name        | Value                                      |
|--------------------|--------------------------------------------|
| `KEYSTORE_BASE64`  | Base64 output from step 4                  |
| `KEY_ALIAS`        | `weatheratmylocation`                      |
| `KEYSTORE_PASSWORD`| Password you set in step 3                 |
| `KEY_PASSWORD`     | Key password you set in step 3             |

### 6. Commit and push
```bash
git add .
git commit -m "initial scaffold"
git push origin main
```

GitHub Actions will trigger automatically. The signed APK appears under  
**Actions → Build Signed APK → Artifacts → WeatherAtMyLocation-release-{n}**

---

## Install on device
```bash
adb install WeatherAtMyLocation-release-1.apk
```
Grant **Location** and **Notifications** when prompted on first open. For timely alerts, also set the app's battery usage to **Unrestricted** (Android Settings → Apps → WeatherAtMyLocation → Battery). Otherwise Android may delay the background checks.

---

## Tech stack
| Layer | Technology |
|---|---|
| Framework | Expo SDK 53 + React Native 0.79 |
| UI | HTML/CSS/JS in `web/`, inlined into one WebView page |
| Maps | Leaflet 1.9.4 + custom canvas wind-particle layer |
| Weather | Open-Meteo APIs (free, no key) |
| Geocoding | Open-Meteo Geocoding, BigDataCloud, Nominatim |
| News | Google News + publisher RSS, Yahoo Finance quotes, collected by GitHub Actions |
| Notifications | expo-notifications + expo-background-task (phone), Notifications API + service worker (web) |
| Build | GitHub Actions → signed APK; GitHub Actions → GitHub Pages (website + news data) |

---

## Ideas for later
- Home-screen widget and background severe-weather notifications (needs native modules)
- Isobar contour lines on the pressure layer
- Historical climate comparison (Open-Meteo archive API)
