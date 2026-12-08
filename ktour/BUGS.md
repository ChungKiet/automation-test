# K-Tour — Bug Log

Found by the automated API, web and real-device mobile suites in this folder. Each bug is reproduced by a test that asserts the
**correct** behaviour and is marked `knownBug(...)`. CI stays green while the bug is open and turns red
when it is fixed, so the marker can be removed and the test kept as a regression guard.

| | |
|---|---|
| **System under test** | `KhanhChung2k5/k_tour` @ `c6b998c` — ASP.NET Core 8 API + MVC admin portal + PostgreSQL 16 (Docker); .NET MAUI Android app on a real phone (OPPO A31, Android 9) |
| **Test date** | 2026-12-07 – 08 |
| **Environment** | Local, isolated: `docker compose up` (throwaway DB, no production data touched) |
| **Result** | 19 confirmed defects (4 critical, 5 high, 8 medium, 2 low) + 1 latent |

## Summary

| ID | Severity | Title | Test(s) |
|---|---|---|---|
| [BUG-01](#bug-01) | 🔴 Critical | Anyone can reset the admin password without logging in | SEC-01 |
| [BUG-02](#bug-02) | 🔴 Critical | POI update/delete report success but never persist | POI-12, POI-14 |
| [BUG-12](#bug-12) | 🔴 Critical | Stored XSS in the admin portal, reachable **without an account** | WEB-10, WEB-13 |
| [BUG-14](#bug-14) | 🔴 Critical | Mobile app crashes on every launch (missing DI registration) | MOB-* (QA build) |
| [BUG-11](#bug-11) | 🟠 High | Admin login error message prints the default admin email and password | WEB-04 |
| [BUG-03](#bug-03) | 🟠 High | Unpaid POIs are published immediately (listing-fee bypass) | SEC-05 |
| [BUG-04](#bug-04) | 🟠 High | Any logged-in user can read visit logs and GPS coordinates of every POI | SEC-02 |
| [BUG-10](#bug-10) | 🟠 High | Priority 99 outranks every paid tier but is billed at the cheapest tier | SEC-08 |
| [BUG-17](#bug-17) | 🟠 High | App crashes on launch when SecureStorage can't be decrypted (no recovery) | MOB-* (device) |
| [BUG-05](#bug-05) | 🟡 Medium | Race condition creates duplicate payment records | CON-01, CON-02 |
| [BUG-06](#bug-06) | 🟡 Medium | Anonymous visits can be attributed to any user | SEC-06 |
| [BUG-09](#bug-09) | 🟡 Medium | No input validation on POI create/update | POI-16 (×8) |
| [BUG-13](#bug-13) | 🟡 Medium | One empty-named POI takes the admin POI page down (500) | WEB-12 |
| [BUG-15](#bug-15) | 🟡 Medium | Geofence visits are only recorded while the Map tab has been opened | MOB-04 |
| [BUG-16](#bug-16) | 🟡 Medium | Geofence race: one walk-in is counted (and announced) twice | MOB-06 |
| [BUG-18](#bug-18) | 🟡 Medium | Login page fails WCAG AA colour contrast | WEB-20 |
| [BUG-19](#bug-19) | 🟡 Medium | Admin dashboard: button with no name + image with no alt text | WEB-21 |
| [BUG-07](#bug-07) | 🟢 Low | Rejected shop owner sees "Invalid credentials" | OWN-02 |
| [BUG-08](#bug-08) | 🟢 Low | Visits for non-existent POIs are accepted and silently dropped | SEC-07 |
| [LATENT-01](#latent-01) | 🟠 High (once BUG-02 is fixed) | Owners can change their own Priority / Rating / ReviewCount | SEC-03, SEC-04 |
| [DATA-01](#data-01) | ℹ️ Data | A production POI sits ~110 km from its street | — |

---

## BUG-01
**Anyone can reset the admin password without logging in** · 🔴 Critical · Security / Broken access control

**Steps**
```bash
curl "http://localhost:5080/api/auth/seed?force=true"
```
**Expected:** `401`/`403`/`404`. A seeding endpoint must not be reachable in a running system.
**Actual:** `200 {"Created":false,"Message":"Admin password reset. Login: admin@heristepai.com / admin123"}`

**Impact:** Full takeover. Any internet user resets the admin password to a value printed in the response, then logs in as admin (approves shop owners, verifies payments, reads all analytics).
**Root cause:** `AuthController.cs:27` `[HttpGet("seed")]` has no `[Authorize]`. The class has no default policy and `SeedService.EnsureAdminAsync(force)` resets the hash.
**Fix:** Remove the endpoint, or restrict it to `Development` + `[Authorize(Roles="Admin")]`. Never echo credentials.

---

## BUG-02
**POI update/delete report success but never persist** · 🔴 Critical · Functional / Data integrity

**Steps:** As shop owner: `PUT /api/poi/{id}` with `Name:"Renamed"` → `200` (body shows new name) → `GET /api/poi/{id}`.
**Expected:** The new name is stored. `DELETE` → POI disappears.
**Actual:** `GET` returns the **old** data. `DELETE` returns `204` but the POI stays active and public.

**Impact:** Shop owners cannot edit or remove listings, and the UI tells them it worked. Narration texts, coordinates and geofence radius can never be corrected.
**Root cause:** `Program.cs:126` sets `UseQueryTrackingBehavior(NoTracking)` globally. `POIService.UpdatePOIAsync` / `DeletePOIAsync` load the entity untracked, change it, and `SaveChanges()` writes nothing. The payment controllers work only because they call `.AsTracking()` explicitly.
**Fix:** Use `.AsTracking()` in write paths (or `_context.Update(entity)`), and add a re-read assertion to the tests (as POI-12 now does).

---

## BUG-03
**Unpaid POIs are published immediately** · 🟠 High · Business logic / Revenue

**Steps:** Shop owner `POST /api/poi` (no payment reported) → anonymous `GET /api/poi`.
**Expected:** The POI stays hidden until an admin verifies the listing fee (the verify endpoint's comment says *"Admin xác nhận → POI.IsActive = true"*).
**Actual:** The POI is in the public catalogue and triggers geofences right away.

**Impact:** The paid-listing model (1–7 M VND per POI) can be skipped completely.
**Root cause:** `Models/POI.cs:20` `IsActive = true` by default, and `CreatePOI` never sets it to `false`.
**Fix:** Force `IsActive = false` on create. Activate only in `POIPaymentsController.Verify`.

---

## BUG-04
**Any logged-in user can read visit logs and GPS coordinates of every POI** · 🟠 High · Privacy / IDOR

**Steps:** Register as a tourist (public sign-up) → `GET /api/analytics/poi/{anyId}/logs`.
**Expected:** `403`. Only the POI's owner or an admin may see its analytics.
**Actual:** `200` with every visit: `UserId`, `Latitude`, `Longitude`, `VisitTime`. `/statistics` behaves the same way.

**Impact:** Location history of other users, plus competitors' traffic data, is open to anyone who signs up.
**Root cause:** `AnalyticsController.cs:179-212`. The class requires only `[Authorize]`, and the ownership check runs only `if (User.IsInRole("ShopOwner"))`, so tourists skip it.
**Fix:** `[Authorize(Roles = "Admin,ShopOwner")]` on both actions (or deny-by-default ownership check).

---

## BUG-10
**Priority 99 outranks every paid tier but is billed at the cheapest tier** · 🟠 High · Business logic

**Steps:** `POST /api/poi` with `Priority: 99` → report payment → amount is `1,000,000` VND.
**Expected:** Priority is limited to the sold tiers (1–3), or priced accordingly.
**Actual:** Accepted. Catalogue order and geofence winner selection (`GeofenceSelection.cs:36`, `OrderByDescending(Priority)`) put it **above every 7 M VND POI**.
**Root cause:** No range validation, and `POIPricing.GetPrice` falls back to the lowest price (`POIPayment.cs:57` `_ => 1_000_000`).
**Fix:** Validate `Priority ∈ {1,2,3}`. Make the pricing switch throw on unknown tiers.

---

## BUG-05
**Race condition creates duplicate payment records** · 🟡 Medium · Concurrency

**Steps:** Send the same report 20× in parallel (5 rounds):
`POST /api/poi-payments/report {POIId}` or `POST /api/subscription-payments/report {DeviceKey, TransferRef,…}`.
**Expected:** Exactly 1 record per POI / per bank transfer (the code tries to de-duplicate).
**Actual:** Up to **3–4 records per transfer**. Observed per-round counts: POI `1, 3, 2, 3, 3`; subscription `1, 3, 4, 4, 1`.

**Impact:** Admin reconciliation queue fills with duplicates, and the same bank transfer can be verified more than once.
**Root cause:** Check-then-insert without a constraint: `POIPaymentsController.cs:56`, `SubscriptionPaymentsController.cs:57`.
**Fix:** Unique partial index (e.g. `POIId WHERE Status IN (Pending,Verified)`; `(DeviceKey, TransferRef)`), then catch the unique violation and return the existing row.

---

## BUG-06
**Anonymous visits can be attributed to any user** · 🟡 Medium · Data integrity

**Steps:** Without a token, `POST /api/analytics/visit {"poiId":X,"userId":"<victim id>"}`.
**Expected:** The `userId` from the body is ignored for unauthenticated calls (or stored as anonymous).
**Actual:** The visit is stored under the victim's user id.
**Impact:** Fake visit history for real users, and inflated or poisoned heatmaps and top-POI rankings that admins and owners rely on.
**Root cause:** `AnalyticsController.cs:137` `userId = request.UserId` when not authenticated.
**Fix:** Use only the JWT subject. Anonymous visits get a server-generated device id. Add rate limiting.

---

## BUG-09
**No input validation on POI create/update** · 🟡 Medium · Validation

All of these return `201` and the POIs go public immediately (see BUG-03):

| Input | Stored |
|---|---|
| `{}` | POI with empty name at (0, 0) |
| `Latitude: 999`, `Longitude: -500` | impossible coordinates |
| `Radius: -5` or `0` | geofence that can never trigger |
| `Priority: 99` | see BUG-10 |
| `PriceMin: 500000, PriceMax: 10000` | inverted price range |

**Fix:** Data annotations / FluentValidation on a dedicated `CreatePoiRequest` DTO instead of binding the EF entity.

---

## BUG-07
**Rejected shop owner sees "Invalid credentials"** · 🟢 Low · UX

**Expected:** `403 {"Code":"ACCOUNT_REJECTED"}` (handled in `AuthController.Login`).
**Actual:** `401 Invalid credentials`. `RejectShopOwnerAsync` also sets `IsActive=false` (`AuthService.cs:91`), and `LoginAsync` filters `IsActive` first, so the rejection branch is unreachable. Users think they mistyped the password.

---

## BUG-08
**Visits for non-existent POIs are accepted and silently dropped** · 🟢 Low

`POST /api/analytics/visit {"poiId":2000000000}` → `202 Accepted`. The background worker then hits an FK violation and drops it. Clients get no error. **Fix:** validate `POId` exists (cached set) before enqueueing.

---

## LATENT-01
**Owners can change their own Priority / Rating / ReviewCount** · 🟠 High once BUG-02 is fixed

`POIService.UpdatePOIAsync` copies `Priority` (`:90`), `Rating` (`:97`) and `ReviewCount` (`:98`) straight from the request body. Today BUG-02 discards every update, so SEC-03/SEC-04 pass by accident. Fixing BUG-02 alone would let an owner pay for tier 1 (1 M VND) and switch to tier 3 (7 M VND), or set a 5.0 rating with 9 999 reviews.
**Fix together with BUG-02:** whitelist owner-editable fields, and require a new payment for tier changes.

---

# Web admin portal

## BUG-12
**Stored XSS in the admin portal, reachable without an account** · 🔴 Critical · Security / XSS

**Steps (anonymous):** `POST /api/auth/register-shop-owner` with `FullName: Lan"><img src=x onerror="window.__xss=1">` → admin opens **Shop owners → Pending**.
**Expected:** The name is shown as text.
**Actual:** The `<img onerror>` runs in the admin's browser (`window.__xss === 1`, see WEB-13). The same works through a POI name on **POI payments** (WEB-10, needs a shop-owner account).

**Impact:** Anyone on the internet gets JavaScript running in the admin session. The page already holds anti-forgery tokens, so the script can approve its own account, verify unpaid listings, or disable other owners.
**Root cause:** User input is written with `@Html.Raw(...)` inside a JavaScript string in an HTML attribute. `.Replace("'", "\\'")` only escapes single quotes, so `"` closes the attribute.
`Views/ShopOwners/Index.cshtml:162`, `:188` · `Views/POIPayments/Index.cshtml:141`
**Fix:** Drop `@Html.Raw`. Put the name in a `data-name="@row.FullName"` attribute (Razor encodes it) and read it in a JS handler. Add a CSP that blocks inline handlers.

---

## BUG-11
**Admin login error message prints the default admin email and password** · 🟠 High · Security / Information disclosure

**Steps:** Open `/Auth/Login`, enter any wrong password.
**Actual:** *"Email hoặc mật khẩu không đúng. Dùng admin@heristepai.com / admin123."*
**Impact:** Combined with BUG-01 (anyone can reset the admin password to that same value), every visitor of the login page is told how to log in as admin.
**Root cause:** `Controllers/AuthController.cs:174`, a development hint left in production code.
**Fix:** Generic message only; remove default credentials from the code and seed admin from a secret.

---

## BUG-13
**One empty-named POI takes the admin POI page down** · 🟡 Medium · Robustness / DoS

**Steps:** Shop owner creates a POI with `Name: ""` (accepted, see BUG-09) → admin opens `/POI`.
**Actual:** `500`. `@poi.Name.Substring(0, 1)` throws `ArgumentOutOfRangeException`. The page stays down for **every** admin until the POI is removed from the database (and it cannot be deleted through the API, see BUG-02).
**Root cause:** `Views/POI/Index.cshtml:79` (same pattern in `ShopOwner/Dashboard.cshtml:343`, `ShopOwner/Edit.cshtml:256`).
**Fix:** Validate `Name` on the API (BUG-09) and render the avatar defensively (`string.IsNullOrEmpty(Name) ? "?" : Name[..1]`).

---

# Mobile app (real device)

Tested on an OPPO A31 (ColorOS, Android 9) with a QA build that points the app to the local API through `adb reverse`. GPS is mocked with Appium. Oracles are the app's own log (`🎯 Geofence entered`, `TTS SpeakAsync completed`) and the visit records in the API.

## BUG-14
**Mobile app crashes on every launch** · 🔴 Critical · Release blocker

**Steps:** Build `main` (commit `805188b` or later) and open the app.
**Actual:** Crash before the first screen:
```
System.InvalidOperationException: Unable to resolve service for type
'HeriStepAI.Mobile.Services.IDeviceCapabilityService' while attempting to activate
'HeriStepAI.Mobile.Services.MobileAuthService'.
```
Full log: [`evidence/BUG-14-startup-crash-logcat.txt`](evidence/BUG-14-startup-crash-logcat.txt)
**Root cause:** `MobileAuthService` and `ApiService` take `IDeviceCapabilityService` in their constructors, but `MauiProgram.cs` never registers it.
**Fix:** `builder.Services.AddSingleton<IDeviceCapabilityService, DeviceCapabilityService>();` (one line; the QA build carries this patch so the other mobile tests can run). A launch smoke test in CI would have caught it.

---

## BUG-15
**Geofence visits are only recorded while the Map tab has been opened** · 🟡 Medium · Analytics

**Steps:** Unlock the app (lands on **Home**), walk into a POI without opening **Map**.
**Actual:** The geofence fires and the narration plays (`🎯 Geofence entered` in the log), but **no visit reaches the API**. Visit counts, heatmaps and the owners' statistics, which owners pay for, under-count every tourist who keeps the app on Home or in the pocket.
**Root cause:** `MainPageViewModel.OnPOIEntered` skips the API call on purpose (*"LogVisitAsync is handled by MapPageViewModel… avoids duplicate log"*), but `MapPageViewModel` only exists after the Map tab is opened.
**Fix:** Log visits in one place that is always alive (`GeofenceService` or the location foreground service), not in a view-model.

---

## BUG-16
**Geofence race: one walk-in is counted twice** · 🟡 Medium · Concurrency

**Steps:** Unlock, open **Map**, walk into a POI (MOB-06 walks past 3 stalls).
**Actual:** For the same location fix the engine fires **twice within ~200 ms on two threads**, and the visit is sent twice:
```
23:05:45.125 [tid 28683] 🎯 Geofence entered: Stall 1 QA … (dist=1,3m)
23:05:45.290 [tid 28657] 🎯 Geofence entered: Stall 1 QA … (dist=1,3m)
23:05:45.492             ✅ Logged geofence visit for Stall 1 QA …
23:05:45.643             ✅ Logged geofence visit for Stall 1 QA …
```
Reproduced in MOB-03 (2/2 runs) and MOB-06. It hits most often on the first fix after start-up.
**Root cause:** Both `MainPageViewModel.OnLocationChanged` (location thread) and `MapPageViewModel.OnLocationChanged` (UI thread) call `CheckGeofence()` on the **same singleton**. `GeofenceService.CheckGeofence` reads `_currentPOI`/`_poiCooldowns` and then writes them with no lock (`Services/GeofenceService.cs:55-66`, check-then-act; `Dictionary` is not thread-safe either).
**Fix:** Call `CheckGeofence` from one place (the location service), and guard the check-and-set with a `lock`.

---

## DATA-01
**A production POI sits ~110 km from its street** · ℹ️ Data quality (production catalogue)

"Cup Đẹp – Beauty In A Cup" (id 15) has longitude `105.6758`. Every other stall on Hồ Thị Kỷ is at `106.67…`, so this is almost certainly a typo for `106.6758`. Tourists will never trigger its geofence. Found while loading the real catalogue for the device tests; reported, not changed.

---

## BUG-17
**App crashes on launch when SecureStorage can't be decrypted** · 🟠 High · Robustness / Release blocker (conditional)

**Steps:** Launch the app on a device whose Android Keystore has lost (or cannot verify) the master key
that backs MAUI SecureStorage — e.g. after a keystore reset, an OS event, or, as seen here, intermittent
hardware-keystore MAC failures on an OPPO/MediaTek device.
**Expected:** The app notices the stored keyset is unreadable, clears SecureStorage, and starts fresh
(the device key simply regenerates; the worst case is the user has to unlock the paywall again).
**Actual:** Unhandled exception on the main thread before the first screen — the app crash-loops and is
unusable until it is reinstalled:
```
FATAL EXCEPTION: main
Caused by: javax.crypto.AEADBadTagException
Caused by: android.security.KeyStoreException: Signature/MAC verification failed
    at androidx.security.crypto.EncryptedSharedPreferences.create(...)
    at AndroidX.Security.Crypto.EncryptedSharedPreferences.Create(...)
```
Full log: [`evidence/BUG-17-securestorage-keystore-crash-logcat.txt`](evidence/BUG-17-securestorage-keystore-crash-logcat.txt)

**Impact:** A returning user whose keystore entry becomes unreadable can never open the app again without
reinstalling — and reinstalling loses their unlocked subscription. This is a well-known MAUI/Xamarin failure
mode (`EncryptedSharedPreferences` + Tink), so it should be handled defensively.
**Root cause:** The first SecureStorage access at start-up is not guarded. `AndroidKeysetManager` reads the
existing keyset and rethrows the keystore `AEADBadTagException` instead of the app catching it.
**Fix:** Wrap the first SecureStorage read in `try/catch`; on failure call `SecureStorage.RemoveAll()`
(or delete the `*_preferences` shared-prefs file + its keyset) and retry once. Add a launch smoke test that
starts the app with a deliberately corrupted keyset.

**✅ Fix implemented & verified (QA build, branch `qa/test-build`).** Added `Services/SecureStore.cs` — wrappers
that, on any SecureStorage failure, delete the corrupt Android Keystore master-key alias **and** the keyset
shared-prefs file (because `RemoveAll()` itself throws on a corrupt keyset), then retry; plus a
`SecureStore.EnsureHealthy()` probe at the top of `MauiProgram.CreateMauiApp()` before any service runs.
`MobileAuthService` and `SubscriptionService` now go through it. Logcat confirms the recovery
(`SecureStore healed: dropped corrupt keyset` → app runs past SecureStorage instead of crashing):
[`evidence/BUG-17-fix-heal-verified-logcat.txt`](evidence/BUG-17-fix-heal-verified-logcat.txt).

> Note: on the test device this was triggered by the hardware keystore itself failing MAC verification
> intermittently after a reboot (not by the test code). The defect is that the app had **no recovery path**
> for it — now fixed. (A separate ColorOS "Theia" no-focus-window watchdog on this specific unit also killed
> the slow cold start during that session; that is a device-state issue, not the SecureStorage defect. The
> mobile tests MOB-01…06 pass when the device keystore is healthy and no heal is needed.)

---

# Accessibility (axe-core · WCAG 2.0/2.1 AA)

Scanned with `@axe-core/playwright`; only **serious/critical** impact is gated (those block keyboard and
screen-reader users), the full violation list is attached to the HTML report.

## BUG-18
**Login page fails WCAG AA colour contrast** · 🟡 Medium · Accessibility

**Steps:** Open `/Auth/Login` → axe scan (WEB-20).
**Actual:** 3 elements fall below the WCAG 2 AA contrast ratio (`color-contrast`, impact *serious*) — low-contrast
placeholder/label/muted text on the login form.
**Impact:** Users with low vision cannot reliably read the form; the page fails WCAG 2.1 AA (1.4.3).
**Fix:** Raise foreground/background contrast to ≥ 4.5:1 for normal text (≥ 3:1 for large text). Check the
muted greys and the primary button text against their backgrounds.

---

## BUG-19
**Admin dashboard: a control has no accessible name and an image has no alt text** · 🟡 Medium · Accessibility

**Steps:** Log in as admin → `/Home/Dashboard` → axe scan (WEB-21).
**Actual:** `button-name` (impact *critical*): a `<button>` (icon-only) exposes no text to assistive tech, so a
screen reader announces only "button". `image-alt` (impact *critical*): an `<img>` has no `alt`, so it is
unlabeled. (Colour-contrast issues are also present on this page.)
**Impact:** Screen-reader users cannot tell what the control does or what the image conveys — WCAG 2.1 A
(1.1.1, 4.1.2).
**Fix:** Add `aria-label` (or visually-hidden text) to icon-only buttons; add meaningful `alt` to images
(or `alt=""` if decorative).
