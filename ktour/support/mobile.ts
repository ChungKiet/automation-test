import { execFileSync } from 'node:child_process';
import { remote } from 'webdriverio';
import { test as apiTest } from './fixtures';

/**
 * Real-device mobile fixtures (Appium 2 + UiAutomator2 driven from the Playwright runner).
 *
 * The QA build of the MAUI app talks to http://127.0.0.1:5080/api/ — `adb reverse` tunnels that
 * port on the phone back to the docker-compose API on this machine, so tests never touch production.
 */
export const APP_PACKAGE = process.env.KTOUR_APP_PACKAGE ?? 'com.companyname.heristepai.qa';
const APPIUM_PORT = Number(process.env.APPIUM_PORT ?? 4723);
const ADB = process.env.ADB ?? 'adb';

export function adb(...args: string[]): string {
  const serial = process.env.ANDROID_SERIAL ? ['-s', process.env.ANDROID_SERIAL] : [];
  return execFileSync(ADB, [...serial, ...args], { encoding: 'utf8' }).trim();
}

export const APK_PATH = process.env.KTOUR_APK ?? 'apps/heristepai-qa.apk';

/**
 * Clean app state. `pm clear` is blocked on ColorOS/MIUI without extra developer toggles,
 * so uninstall + install (-g grants runtime permissions such as location) is the portable way.
 * It also wipes SecureStorage, i.e. the device key and any cached subscription.
 */
export function freshInstall() {
  try { adb('uninstall', APP_PACKAGE); } catch { /* not installed */ }
  adb('install', '-g', APK_PATH);
}

/**
 * Appium Settings is the mock-location provider. On ColorOS `pm grant` is blocked, so Appium
 * cannot give it location permission and GPS mocking silently does nothing. `install -g` still
 * works, so (re)install it with runtime permissions granted.
 */
function ensureMockLocationProvider() {
  const granted = adb('shell', 'dumpsys', 'package', 'io.appium.settings').includes('ACCESS_FINE_LOCATION: granted=true');
  if (granted) return;
  const apk = require.resolve('io.appium.settings/apks/settings_apk-debug.apk', {
    paths: [`${process.env.APPIUM_HOME ?? '.appium'}/node_modules/appium-uiautomator2-driver`],
  });
  adb('install', '-r', '-g', apk);
}

function launchActivity(): string {
  const out = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', APP_PACKAGE).split('\n').pop()!;
  if (!out.includes('/')) throw new Error(`${APP_PACKAGE} is not installed on the device (run: adb install apps/heristepai-qa.apk)`);
  return out.split('/')[1];
}

type Driver = WebdriverIO.Browser;

type MobileFixtures = {
  /** Fresh app state (data cleared → paywall shows), API tunnel ready. */
  driver: Driver;
};

export const test = apiTest.extend<MobileFixtures>({
  driver: async ({}, use, testInfo) => {
    adb('reverse', 'tcp:5080', 'tcp:5080');
    ensureMockLocationProvider();
    freshInstall();

    const driver = await remote({
      hostname: '127.0.0.1',
      port: APPIUM_PORT,
      logLevel: 'warn',
      connectionRetryTimeout: 180_000,
      capabilities: {
        platformName: 'Android',
        'appium:automationName': 'UiAutomator2',
        'appium:appPackage': APP_PACKAGE,
        // MAUI generates a hashed activity name (crc64…MainActivity) — resolve it from the installed package.
        'appium:appActivity': process.env.KTOUR_APP_ACTIVITY ?? launchActivity(),
        'appium:noReset': true, // freshInstall() already reset state; -g granted location permissions
        // No `am start -S`: on ColorOS a force-stop of the app makes OppoClearManager kill the
        // UiAutomator2 instrumentation as well ("instrumentation process is not running").
        'appium:dontStopAppOnReset': true,
        // ColorOS/MIUI forbid `settings put global` over adb without extra developer toggles.
        'appium:ignoreHiddenApiPolicyError': true,
        'appium:newCommandTimeout': 300,
        'appium:uiautomator2ServerLaunchTimeout': 120_000,
      },
    });

    await use(driver);

    // Evidence for the HTML report: final screen of every mobile test.
    const png = await driver.takeScreenshot().catch(() => undefined);
    if (png) await testInfo.attach('device-screen', { body: Buffer.from(png, 'base64'), contentType: 'image/png' });
    await driver.deleteSession().catch(() => undefined);
  },
});

export { expect } from '@playwright/test';

// ---------------------------------------------------------------------------------------------
// Helpers

/** Find an element whose text or content-desc contains `text` (MAUI renders labels as TextView). */
export function byText(driver: Driver, text: string) {
  const esc = text.replace(/"/g, '\\"');
  return driver.$(`android=new UiSelector().textContains("${esc}")`);
}

export async function tapText(driver: Driver, text: string, timeout = 20_000) {
  const el = await byText(driver, text);
  await el.waitForDisplayed({ timeout });
  await el.click();
}

/** Scroll a scrollable container until the text is visible, then tap it. */
export async function scrollToAndTap(driver: Driver, text: string) {
  const esc = text.replace(/"/g, '\\"');
  const el = await driver.$(`android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().textContains("${esc}"))`);
  await el.click();
}

/** Mock the device GPS (Appium Settings acts as mock-location provider on real devices). */
export async function setGps(driver: Driver, latitude: number, longitude: number) {
  await driver.setGeoLocation({ latitude, longitude, altitude: 5 });
}

/** Offset a coordinate by metres (north / east). Good enough for geofence distances < 1 km. */
export function offsetMeters(lat: number, lng: number, north: number, east: number) {
  const dLat = north / 111_320;
  const dLng = east / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { lat: lat + dLat, lng: lng + dLng };
}

// ---------------------------------------------------------------------------------------------
// Journey helpers

type ApiActor = { api: import('./api-client').KTourApi };

/**
 * Get past the paywall fast: read the device-bound transfer ref from the UI, report + verify it
 * through the API (the paywall UI itself is covered by MOB-01), then let the app re-check.
 */
export async function unlockApp(driver: Driver, anon: import('./api-client').KTourApi, admin: ApiActor) {
  await tapText(driver, 'Gói Ngày', 60_000);
  const refEl = await driver.$('android=new UiSelector().textMatches("HSA[0-9A-F]{6}[DWMY]")');
  await refEl.waitForDisplayed({ timeout: 15_000 });
  const transferRef = await refEl.getText();
  const report = await anon.reportSubscription({ DeviceKey: transferRef.slice(3, 9), TransferRef: transferRef, PlanCode: 'D', AmountVnd: 29_000, Platform: 'Android' });
  const { id } = await report.json();
  await admin.api.verifySubscription(id, 'unlocked by test helper');
  await scrollToAndTap(driver, 'Kiểm tra đã duyệt');
  await (await byText(driver, 'Bản đồ')).waitForDisplayed({ timeout: 60_000 });
  await acceptOsPermissionPrompts(driver);
}

/**
 * ColorOS adds its own runtime-permission layer on top of Android: even with `install -g` it asks
 * "<app> yêu cầu Truy cập thông tin vị trí. Cho phép?" and auto-DENIES after a 7 s countdown.
 * Unanswered, the app never receives a location fix — geofencing silently does nothing.
 */
export async function acceptOsPermissionPrompts(driver: Driver, waitMs = 8_000) {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    const allow = await driver.$('android=new UiSelector().textMatches("(?i)^(Cho phép|Allow|While using the app|Khi dùng ứng dụng)$")');
    if (await allow.isExisting()) {
      await allow.click();
      continue; // a second prompt (e.g. notifications) may follow
    }
    await driver.pause(500);
  }
}

/** Clear logcat so later assertions only see this test's app logs. */
export function clearLogcat() {
  adb('logcat', '-c');
}

/** App log lines (AppLog → logcat tag "HeriStepAI"). */
export function appLogs(): string {
  return adb('logcat', '-d', '-s', 'HeriStepAI:I');
}

/** Tap a bottom tab of the MAUI Shell (tabs are rendered with their title text). */
export async function openTab(driver: Driver, title: 'Trang chủ' | 'Bản đồ' | 'Địa điểm' | 'Cài đặt') {
  await tapText(driver, title);
}
