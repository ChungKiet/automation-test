import { Page, Locator, expect } from '@playwright/test';

/** Page objects for the HeriStepAI web portal (ASP.NET Core MVC, cookie auth). */

export class LoginPage {
  readonly email: Locator;
  readonly password: Locator;
  readonly submit: Locator;

  constructor(private readonly page: Page) {
    this.email = page.locator('#email');
    this.password = page.locator('#password');
    this.submit = page.locator('#loginBtn');
  }

  async goto() {
    await this.page.goto('/Auth/Login');
  }

  async login(email: string, password: string) {
    await this.goto();
    await this.email.fill(email);
    await this.password.fill(password);
    await this.submit.click();
  }
}

export class RegisterShopOwnerPage {
  constructor(private readonly page: Page) {}

  async register(data: { Username: string; Email: string; Password: string; FullName?: string; Phone?: string }) {
    await this.page.goto('/Auth/RegisterShopOwner');
    await this.page.locator('#Username').fill(data.Username);
    await this.page.locator('#Email').fill(data.Email);
    await this.page.locator('#Password').fill(data.Password);
    if (data.FullName) await this.page.locator('#FullName').fill(data.FullName);
    if (data.Phone) await this.page.locator('#Phone').fill(data.Phone);
    await this.page.locator('form button[type="submit"]').click();
  }
}

export class ApprovalsPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto('/Approvals');
    await expect(this.page).toHaveTitle(/Duyệt chủ quán/);
  }

  rowFor(email: string): Locator {
    return this.page.locator('tr', { hasText: email });
  }

  async approve(email: string) {
    await this.rowFor(email).getByRole('button', { name: /Duyệt/ }).click();
    await expect(this.page.getByText('Đã duyệt tài khoản chủ quán.')).toBeVisible();
  }
}

export class CreatePoiPage {
  constructor(private readonly page: Page) {}

  async create(poi: { name: string; description: string; lat: number; lng: number; address: string; radius?: number; priority?: 1 | 2 | 3; narration: Partial<Record<'vi' | 'en' | 'ko' | 'zh' | 'ja' | 'th' | 'fr', string>> }) {
    await this.page.goto('/ShopOwner/Create');
    await this.page.locator('#Name').fill(poi.name);
    await this.page.locator('#Description').fill(poi.description);
    await this.page.locator('#Address').fill(poi.address);
    await this.page.locator('#Latitude').fill(String(poi.lat));
    await this.page.locator('#Longitude').fill(String(poi.lng));
    if (poi.radius) await this.page.locator('#Radius').fill(String(poi.radius));
    for (const [lang, text] of Object.entries(poi.narration)) {
      await this.page.locator(`[data-bs-target="#tab-${lang}"]`).click();
      await this.page.locator(`#TextContent_${lang}`).fill(text!);
    }
    if (poi.priority) await this.page.locator('#Priority').selectOption(String(poi.priority));
    await this.page.getByRole('button', { name: /Lưu địa điểm/ }).click();
    await this.page.waitForURL(/\/ShopOwner\/PaymentPending\/\d+/);
    return Number(this.page.url().match(/PaymentPending\/(\d+)/)![1]);
  }
}

export class PaymentPendingPage {
  constructor(private readonly page: Page) {}

  async reportTransfer() {
    await this.page.getByRole('button', { name: /Tôi đã chuyển khoản/ }).click();
    await this.page.waitForURL(/\/ShopOwner\/PaymentPending\/\d+/);
  }

  transferRef(): Locator {
    return this.page.getByText(/POIPAY-\d+-[A-F0-9]{6}/).first();
  }
}

export class PoiPaymentsPage {
  constructor(private readonly page: Page) {}

  async goto(status?: string) {
    await this.page.goto(status ? `/POIPayments?status=${status}` : '/POIPayments');
    await expect(this.page).toHaveTitle(/Thanh toán kích hoạt POI/);
  }

  rowFor(transferRef: string): Locator {
    return this.page.locator('tr', { hasText: transferRef });
  }

  /** Verify button opens a native confirm() — accept it. */
  async verify(transferRef: string) {
    this.page.once('dialog', (d) => d.accept());
    await this.rowFor(transferRef).locator('form[action*="Verify"] button').click();
    await expect(this.page.getByText('Đã xác nhận. POI đã được kích hoạt.')).toBeVisible();
  }
}
