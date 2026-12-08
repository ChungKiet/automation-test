# Test strategy — K-Tour (HeriStepAI)

A short account of *how* this suite was designed, so the test choices can be judged, not just the pass count.

## 1. What the product is, and where risk lives

K-Tour is a geofenced audio food tour: a .NET MAUI Android app plays a narration when a tourist walks
into a stall's geofence; shop owners pay a listing fee per stall; admins reconcile bank transfers in a web portal.

The money and the trust sit in three places, so that is where the testing is deepest:

| Risk area | Why it matters | Where it is tested |
|---|---|---|
| **Access control** | Owners' analytics, admin actions, and other owners' data must not leak or be forgeable | `rbac.spec.ts`, `security.spec.ts` |
| **Money / listing fees** | A stall must not go live or rank higher than it was paid for; a transfer must be counted once | `payments.spec.ts`, `concurrency.spec.ts` |
| **The geofence itself** | It is the product. If it mis-fires or mis-counts, narration and paid analytics are wrong | `geofence.spec.ts` on a real phone |

## 2. The test pyramid used here

- **API layer (135 tests) is the base.** Fast, stable, and able to assert on exact status codes and bodies.
  Most business rules and every access-control combination are proven here.
- **Web UI (8 tests) covers only what the browser adds:** the real admin/owner journeys, rendering, and
  client-side security (stored XSS). Business rules already covered by the API are *not* retested through the UI.
- **Mobile (6 tests) covers only what the device adds:** real GPS, the geofence engine, text-to-speech, and
  the paywall-to-bank-transfer flow. It reuses the API client to set up and verify state, so the phone is only
  used for what cannot be checked any other way.
- **Load (k6)** sits beside the pyramid to answer a capacity question, not a correctness one.

This keeps the slow, flaky layers (browser, real device) thin and the fast layer thick.

## 3. Principles

- **Assert the intended behaviour, not the current one.** A test says what *should* happen. When the product
  does the wrong thing, the test is marked `knownBug('BUG-xx')` — an *expected failure* that keeps CI green
  while the bug is open and fails loudly the day it is fixed, which is the signal to promote it to a plain
  regression test. This is how a bug backlog and a regression suite are the same artifact here.
- **Re-read after writing.** Update/delete tests read the data back instead of trusting the response body.
  BUG-02 (edits that report success but never persist) was invisible until this rule was applied.
- **No shared state.** Every test makes its own users, stalls and GPS area through the public API, so the whole
  suite runs in parallel and in any order. No ordering dependencies, no cleanup step.
- **Oracles that do not depend on pixels.** Mobile assertions use the app's own log and the API, not screen
  text, so they do not break on a label or layout change. Screenshots/videos are attached as evidence only.
- **Reproduce races deliberately.** Concurrency is tested with N parallel requests over several rounds, and
  per-round counts are recorded as annotations, so a race is demonstrated rather than hoped for.

## 4. Environment and data

- The system under test is built from source and run in Docker (`docker compose`) with a throwaway
  (tmpfs) PostgreSQL. Every run starts clean; production is never touched.
- The phone reaches the local API through `adb reverse`, so device tests also stay off production.
- For demos and screenshots, the **real** stall catalogue (names, photos, 7-language narration) is read
  once, read-only, from the public catalogue endpoint and loaded into the local DB (`npm run seed:real`).

## 5. What is intentionally out of scope (and why)

- **iOS** — the app ships Android first; no device available.
- **Real TTS audio quality / real map tiles** — third-party; the tests assert the app *requested* narration
  and that the engine reported completion, not how it sounds.
- **Visual regression** — would add flakiness for little risk on this product; revisit if the UI stabilises.
- **Penetration testing beyond the found classes** — the security tests cover the OWASP classes that apply
  (broken access control, injection, IDOR). A full pentest is a separate engagement.

## 6. CI

GitHub Actions builds the stack and runs the API and web suites on every push and nightly against the latest
app `main`, uploading the HTML + JUnit reports. The mobile suite needs a physical phone and runs locally or
on a device farm. See [`.github/workflows/ktour-api.yml`](../.github/workflows/ktour-api.yml).
