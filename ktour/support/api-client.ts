import { APIRequestContext, APIResponse, expect } from '@playwright/test';

/**
 * Thin typed wrapper over the K-Tour REST API.
 * Every method returns the raw APIResponse so tests can assert status codes
 * (essential for RBAC / negative tests). Use `json()` helpers for the happy path.
 */
export class KTourApi {
  constructor(
    private readonly request: APIRequestContext,
    private readonly token?: string,
  ) {}

  /** Same HTTP context, different identity. */
  as(token?: string): KTourApi {
    return new KTourApi(this.request, token);
  }

  private headers(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  get(url: string, params?: Record<string, string | number | boolean>): Promise<APIResponse> {
    return this.request.get(url, { headers: this.headers(), params });
  }
  post(url: string, data?: unknown): Promise<APIResponse> {
    return this.request.post(url, { headers: this.headers(), data: data ?? {} });
  }
  put(url: string, data?: unknown): Promise<APIResponse> {
    return this.request.put(url, { headers: this.headers(), data: data ?? {} });
  }
  patch(url: string, data?: unknown): Promise<APIResponse> {
    return this.request.patch(url, { headers: this.headers(), data: data ?? {} });
  }
  delete(url: string): Promise<APIResponse> {
    return this.request.delete(url, { headers: this.headers() });
  }

  // ---- Auth ---------------------------------------------------------------
  login(email: string, password: string) {
    return this.post('/api/auth/login', { Email: email, Password: password });
  }
  registerTourist(body: { Email: string; Password: string; Username?: string; FullName?: string }) {
    return this.post('/api/auth/register-tourist', body);
  }
  registerShopOwner(body: { Username: string; Email: string; Password: string; FullName?: string; Phone?: string }) {
    return this.post('/api/auth/register-shop-owner', body);
  }
  approveShopOwner(id: number) {
    return this.post(`/api/auth/approve-shop-owner/${id}`);
  }
  rejectShopOwner(id: number) {
    return this.post(`/api/auth/reject-shop-owner/${id}`);
  }
  me() {
    return this.get('/api/auth/me');
  }

  // ---- POI ----------------------------------------------------------------
  listPois() {
    return this.get('/api/poi');
  }
  getPoi(id: number) {
    return this.get(`/api/poi/${id}`);
  }
  getPoiContent(id: number, lang: string) {
    return this.get(`/api/poi/${id}/content/${lang}`);
  }
  createPoi(body: Record<string, unknown>) {
    return this.post('/api/poi', body);
  }
  updatePoi(id: number, body: Record<string, unknown>) {
    return this.put(`/api/poi/${id}`, body);
  }
  deletePoi(id: number) {
    return this.delete(`/api/poi/${id}`);
  }
  myPois() {
    return this.get('/api/poi/my-pois');
  }

  // ---- POI payments -------------------------------------------------------
  reportPoiPayment(poiId: number) {
    return this.post('/api/poi-payments/report', { POIId: poiId });
  }
  poiPaymentByPoi(poiId: number) {
    return this.get(`/api/poi-payments/by-poi/${poiId}`);
  }
  listPoiPayments(status?: string) {
    return this.get('/api/poi-payments', status ? { status } : undefined);
  }
  verifyPoiPayment(id: number, note?: string) {
    return this.post(`/api/poi-payments/${id}/verify`, { Note: note });
  }
  rejectPoiPayment(id: number, note?: string) {
    return this.post(`/api/poi-payments/${id}/reject`, { Note: note });
  }

  // ---- Mobile subscription payments --------------------------------------
  reportSubscription(body: { DeviceKey: string; TransferRef: string; PlanCode: string; AmountVnd: number; PlanLabel?: string; Platform?: string }) {
    return this.post('/api/subscription-payments/report', body);
  }
  entitlement(deviceKey: string) {
    return this.get('/api/subscription-payments/entitlement', { deviceKey });
  }
  listSubscriptions(status?: string) {
    return this.get('/api/subscription-payments', status ? { status } : undefined);
  }
  verifySubscription(id: number, note?: string) {
    return this.post(`/api/subscription-payments/${id}/verify`, { Note: note });
  }

  // ---- Analytics ----------------------------------------------------------
  logVisit(body: { poiId: number; userId?: string; latitude?: number; longitude?: number; visitType?: number }) {
    return this.post('/api/analytics/visit', body);
  }
  poiStatistics(poiId: number) {
    return this.get(`/api/analytics/poi/${poiId}/statistics`);
  }
  poiVisitLogs(poiId: number) {
    return this.get(`/api/analytics/poi/${poiId}/logs`);
  }
}

/** Assert status and parse JSON in one step, with the body in the failure message. */
export async function expectJson<T = any>(res: APIResponse, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text.slice(0, 500)}`).toBe(status);
  return (text ? JSON.parse(text) : undefined) as T;
}
