# K-Tour QA Automation: API · Web · Real-device Mobile · Load

End-to-end test automation for **K-Tour (HeriStepAI)**, a geofenced audio food tour. A .NET MAUI Android
app speaks a narration in the tourist's language when they walk up to a street-food stall. Shop owners pay
to list their stalls, and admins reconcile the bank transfers in a web portal.

> **Outcome: 150+ automated tests across 3 layers, plus a k6 load test, found 19 confirmed bugs, 4 of them critical.**
> The critical ones: anyone can reset the admin password, stall edits are never saved, an anonymous sign-up
> can run script in the admin portal, and the Android app crashes on launch.
> See **[BUGS.md](BUGS.md)** for each one, with steps, impact, root cause (file:line) and fix,
> and **[TEST-STRATEGY.md](TEST-STRATEGY.md)** for how the suite was designed.

<p align="center">
  <img src="evidence/mobile/MOB-05-home.png" width="220" alt="Home tab">
  <img src="evidence/mobile/MOB-05-places.png" width="220" alt="Real stalls listed in the app">
  <img src="evidence/mobile/MOB-05-map.png" width="220" alt="Mocked GPS on Hồ Thị Kỷ opens the stall the tourist is standing at">
</p>
<p align="center"><sub>Captured by test MOB-05 on a real OPPO A31. The GPS is mocked to Hồ Thị Kỷ street, and the map opens the stall
33 m away with its narration. The real stall catalogue is loaded into the local test database.</sub></p>

## Coverage

| Layer | Tool | Tests | What it proves |
|---|---|---:|---|
| **API** | Playwright `APIRequestContext` + zod | 135 | Role × endpoint matrix (19 × 4), auth & JWT tampering, POI CRUD & IDOR, tiered listing fees, subscription lifecycle, abuse cases, race conditions |
| **Web admin portal** | Playwright UI, page objects | 10 | Shop-owner journey from sign-up to a live, narrated stall (two browsers: owner and admin), portal access control, stored XSS, crash resilience |
| **Accessibility** | axe-core + Playwright | 2 | WCAG 2.0/2.1 AA scan of the login page and admin dashboard (serious/critical gated) |
| **Cross-browser** | Playwright | smoke + a11y | The critical journey and the a11y scans also run on **Firefox** and **WebKit** |
| **Mobile, real Android phone** | Appium 2 + UiAutomator2, driven from Playwright | 6 | Paywall ⇄ bank-transfer reconciliation, catalogue, **GPS-mocked geofence walk-ins**: narration spoken, visit logged, cooldown, overlapping-POI priority, duplicate counting |
| **Load** | k6 (Docker) | 3 scenarios | Mobile traffic mix: catalogue browsing, geofence visits, device heartbeats |

### Highlights

- **Geofencing tested on a real phone, not a simulator.** The test moves the phone's GPS
  (far away → 120 m outside → inside → leave → come back) and checks three independent oracles: the app's
  geofence log, the text-to-speech engine confirming the Vietnamese narration was spoken, and the visit record in the API.
  This found two analytics bugs: visits are lost unless the Map tab was opened (BUG-15), and a thread race
  counts one walk-in twice (BUG-16).
- **Cross-layer journeys.** In MOB-01 the phone shows a device-bound bank-transfer reference. The test reads
  it from the screen, checks the server recorded the payment as *pending*, checks the app stays locked, has an
  admin verify the payment through the API, and then checks the app unlocks.
- **Security from the attacker's side.** An anonymous shop-owner sign-up with a crafted name runs JavaScript in
  the admin's browser (BUG-12). The test asserts on `window.__xss`, not on the HTML source, and captures the proof:

  <p align="center"><img src="evidence/web/BUG-12-xss-admin-session.png" width="640" alt="Injected script from an anonymous sign-up running in the admin session"></p>
  <p align="center"><sub>Red banner: script that came from a public, unauthenticated sign-up form, executing inside the logged-in admin's session.</sub></p>

- **Load result** (local Docker, 100 s, 3 scenarios): **14,825 requests, 0 % errors**. p95: catalogue 14.1 ms,
  visit 3.3 ms, heartbeat 3.4 ms. All 8,149 accepted visits were found in the database afterwards, so the
  async visit queue lost no writes.

### The report

`npm run report` opens the full Playwright report with traces, screenshots and videos of failures.

<p align="center"><img src="evidence/web/playwright-report.png" width="760" alt="Playwright HTML report: 143 API and web tests passing"></p>

## How it is built

```
ktour/
├── docker-compose.yml          # System under test: API + web portal (built from GitHub) + throwaway PostgreSQL
├── playwright.config.ts        # projects: api · web · mobile
├── support/
│   ├── api-client.ts           # typed client; returns raw responses so negative tests can assert status codes
│   ├── fixtures.ts             # per-test actors: anon / tourist / owner / otherOwner / admin, plus createActivePoi()
│   ├── factories.ts            # unique test data, so suites run fully in parallel
│   ├── schemas.ts              # zod contract schemas
│   ├── pages.ts                # web page objects (login, approvals, create POI, payments)
│   ├── mobile.ts               # Appium session fixture, GPS mocking, app-log oracle, paywall unlock helper
│   └── known-bug.ts            # knownBug(): CI stays green while a bug is open, turns red when it is fixed
├── tests/{api,web,mobile}/
├── load/mobile-traffic.js      # k6 scenarios + thresholds
├── seed/seed-real-pois.py      # loads the real stall catalogue into the LOCAL database (demo data)
├── evidence/                   # crash logs, device screenshots
└── BUGS.md
```

**Design choices**
- **Isolated and repeatable.** `docker compose up` builds the real API and portal with a tmpfs database. The
  phone reaches that local API through `adb reverse`, so no test ever touches production.
- **No shared state.** Every test creates its own users, stalls and GPS area, so the API and web suites run in parallel (about 30 s).
- **Assert the right behaviour.** Confirmed bugs are marked `knownBug('BUG-xx')`: the test is an expected
  failure while the bug is open and fails loudly once it is fixed, which is the cue to keep it as a regression guard.
- **Check that writes really happened.** Update tests read data back instead of trusting the response.
  That is how BUG-02 (edits silently dropped) was found.
- **Oracles that don't depend on pixels.** Mobile assertions use the app's own log and the API, not
  fragile UI text or screenshots. Screenshots are attached to the report as evidence only.

### Real-device notes (ColorOS)

Getting stable runs on a consumer phone took a few device-specific fixes, all documented in `support/mobile.ts`:
- `pm clear` is blocked, so each test reinstalls the app with `install -g`.
- ColorOS asks for location permission again even after `-g`, and silently denies it after 7 s. Without this
  fix GPS mocking appears to "do nothing".
- Appium's default force-stop before launch makes ColorOS also kill the UiAutomator2 server. It is disabled with `dontStopAppOnReset`.
- Appium Settings (the mock-location provider) is reinstalled with permissions when needed.
- Rarely (about 1 in 8 launches) the MediaTek firmware's `apitrace` hook turns a system stack-dump signal into a kill during app start-up. The mobile project allows one retry, and any test that needed it shows as **flaky** in the report.

## Run it

Prerequisites: Docker Desktop and Node.js 20 or newer. The mobile suite also needs the Android platform tools, JDK 17 and an Android phone with USB debugging.

```bash
cd ktour
npm ci
npm run sut:up            # build & start API + portal + DB (first build ~3 min)
npm test                  # API + web suites
npm run test:security     # only @security / @concurrency
npm run report            # HTML report with traces, screenshots and videos of failures

# Optional: the real stall catalogue (names, photos, narration in 7 languages) for demos
curl https://heristep.onrender.com/api/poi -o seed/real-pois.json
npm run seed:real

# Mobile (real phone)
npx appium driver install uiautomator2@3
npm run appium            # in a second terminal
npm run test:mobile       # QA build expected at apps/heristepai-qa.apk

npm run load              # k6 in Docker against the same stack
npm run sut:down
```

The QA build is the app's own source plus a `QaBuild` switch that points it to `http://127.0.0.1:5080/api/`
(reached through `adb reverse`) and carries the one-line fix for BUG-14, so the rest of the app can be tested.

## CI

[`.github/workflows/ktour-api.yml`](../.github/workflows/ktour-api.yml) runs on every push and nightly
against the latest `k_tour` main. It builds the stack, runs a type check and the API and web suites, and uploads
the HTML and JUnit reports. The mobile suite needs a physical phone and runs locally (or on a device farm).
