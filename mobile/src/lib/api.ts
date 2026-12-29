import * as FileSystem from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import {
  AIConversation,
  AIConversationDetail,
  AIMessageSendResponse,
  AdminAnnouncementItem,
  AdminBudgetRecordOut,
  AdminDashboardStats,
  AdminResetPasswordResponse,
  AdminTransactionRecordOut,
  AdminUserItem,
  AppConfigItem,
  AppNotification,
  BudgetHistoryItem,
  BudgetItem,
  BudgetPeriodSummary,
  Category,
  DashboardResponse,
  EnhancedAnalyticsResponse,
  NotificationListResponse,
  NotificationPreferences,
  OtpSendResponse,
  OtpVerifyResponse,
  PaymentScreenshotRecord,
  ReconciliationMatch,
  ReconciliationSession,
  SavingsDashboardResponse,
  SavingsGoal,
  ScreenshotAnalyzeResponse,
  SystemCategoryItem,
  TokenResponse,
  Transaction,
  TransactionListResponse,
  TransactionType,
  User,
  UserSettings,
  VoiceConfirmRequest,
  VoiceEntryHistory,
  VoiceParseResponse,
} from "@/types";

const ACCESS_KEY = "met_access_token";
const REFRESH_KEY = "met_refresh_token";
const CACHED_USER_KEY = "met_cached_user";
const API_URL_KEY = "met_custom_api_url";

const PROD_API_BASE = "https://arthly-vqnn.onrender.com/api/v1";

const DEFAULT_API_BASE =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ||
  (__DEV__
    ? Platform.OS === "android"
      ? "http://10.0.2.2:8000/api/v1"
      : "http://localhost:8000/api/v1"
    : PROD_API_BASE);

let cachedApiBase: string | null = null;
let wakePromise: Promise<boolean> | null = null;
let lastHealthOkAt = 0;
const inFlightGets = new Map<string, Promise<any>>();

function isLoopbackUrl(url: string): boolean {
  return /^https?:\/\/(10\.0\.2\.2|localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url.trim());
}

export async function getApiBaseUrl(): Promise<string> {
  if (cachedApiBase) return cachedApiBase;
  const stored = await SecureStore.getItemAsync(API_URL_KEY);
  let resolved = stored ? stored.trim().replace(/\/$/, "") : DEFAULT_API_BASE;
  // Self-heal real phones / OTA builds that accidentally saved emulator localhost URL
  if (!__DEV__ && stored && isLoopbackUrl(resolved)) {
    await SecureStore.deleteItemAsync(API_URL_KEY).catch(() => {});
    resolved = PROD_API_BASE;
  }
  cachedApiBase = resolved;
  return resolved;
}

/**
 * Single-flight wake gate for Render free-tier hibernation.
 * Ensures only ONE /health request hits a sleeping Render instance at a time,
 * preventing `x-render-routing: hibernate-rate-limited` (HTTP 429) storms.
 */
async function ensureServerAwake(force = false): Promise<boolean> {
  if (!force && Date.now() - lastHealthOkAt < 45_000) return true;
  if (wakePromise) return wakePromise;
  wakePromise = (async () => {
    try {
      const base = await getApiBaseUrl();
      const healthUrl = base.replace(/\/api\/v1\/?$/, "") + "/health";
      const delays = force ? [3000, 6000] : [0, 4500];
      for (const delay of delays) {
        if (delay > 0) await sleep(delay);
        try {
          const res = await fetchWithTimeout(healthUrl, { method: "GET" }, 18000);
          if (res.ok) {
            lastHealthOkAt = Date.now();
            return true;
          }
          if (res.status !== 429 && res.status !== 502 && res.status !== 503 && res.status !== 504) {
            return true;
          }
        } catch {
          // continue calm retry
        }
      }
      return false;
    } finally {
      wakePromise = null;
    }
  })();
  return wakePromise;
}

export async function wakeServerQuietly(): Promise<void> {
  await ensureServerAwake(false).catch(() => {});
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/$/, "");
  if (!cleaned) {
    await SecureStore.deleteItemAsync(API_URL_KEY);
    cachedApiBase = DEFAULT_API_BASE;
    return DEFAULT_API_BASE;
  }
  const normalized = cleaned.endsWith("/api/v1") ? cleaned : `${cleaned}/api/v1`;
  await SecureStore.setItemAsync(API_URL_KEY, normalized);
  cachedApiBase = normalized;
  return normalized;
}

export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(ACCESS_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_KEY);
}

export async function storeTokens(access: string, refresh: string) {
  await SecureStore.setItemAsync(ACCESS_KEY, access);
  await SecureStore.setItemAsync(REFRESH_KEY, refresh);
}

export async function storeCachedUser(user: User) {
  try {
    await SecureStore.setItemAsync(CACHED_USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage limits
  }
}

export async function getCachedUser(): Promise<User | null> {
  try {
    const raw = await SecureStore.getItemAsync(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export async function clearTokens() {
  await SecureStore.deleteItemAsync(ACCESS_KEY);
  await SecureStore.deleteItemAsync(REFRESH_KEY);
  await SecureStore.deleteItemAsync(CACHED_USER_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let refreshPromise: Promise<"ok" | "invalid" | "transient"> | null = null;

async function tryRefreshToken(): Promise<"ok" | "invalid" | "transient"> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) return "invalid";
    try {
      const base = await getApiBaseUrl();
      const res = await fetch(`${base}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (res.status === 401 || res.status === 403) {
        await clearTokens();
        return "invalid";
      }
      if (!res.ok) {
        // Never log out user on transient 429 / 502 / 503 / 504 server responses
        return "transient";
      }
      const data: TokenResponse = await res.json();
      await storeTokens(data.access_token, data.refresh_token);
      if (data.user) {
        await storeCachedUser(data.user);
      }
      return "ok";
    } catch {
      // Never log out user on offline / network timeout
      return "transient";
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = 28000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
  transientAttempt = 0
): Promise<T> {
  const base = await getApiBaseUrl();
  const token = await getAccessToken();
  const method = (options.method || "GET").toUpperCase();
  const isIdempotentGet = method === "GET";
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(`${base}${path}`, { ...options, headers }, isIdempotentGet ? 20000 : 38000);
  } catch (err: any) {
    // Coordinate retries through single-flight wake lock instead of parallel retry storms
    if (isIdempotentGet && transientAttempt < 1) {
      await ensureServerAwake(true);
      return executeRequest<T>(path, options, retryOn401, transientAttempt + 1);
    }
    const isTimeout = err?.name === "AbortError";
    throw new ApiError(
      isTimeout
        ? "Arthly server is waking up. Please wait a moment and tap Retry."
        : "Cannot connect to Arthly server. Please check internet and tap Retry.",
      0
    );
  }

  if (
    isIdempotentGet &&
    transientAttempt < 1 &&
    (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)
  ) {
    // Wait on ONE shared wake probe instead of slamming Render's hibernate limiter with parallel retries
    const isHibernateLimit =
      res.headers.get("x-render-routing") === "hibernate-rate-limited" || res.status === 429;
    if (isHibernateLimit) {
      await ensureServerAwake(true);
    } else {
      const retryAfterSec = Number(res.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 8
          ? retryAfterSec * 1000
          : 2500;
      await sleep(waitMs);
    }
    return executeRequest<T>(path, options, retryOn401, transientAttempt + 1);
  }

  if (res.ok) {
    lastHealthOkAt = Date.now();
  }

  if (res.status === 401 && retryOn401 && (await getRefreshToken())) {
    const refreshed = await tryRefreshToken();
    if (refreshed === "ok") {
      return executeRequest<T>(path, options, false, transientAttempt);
    }
    if (refreshed === "transient") {
      throw new ApiError(
        "Server is waking up. Your login session is saved — please tap Retry in a moment.",
        503
      );
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let hasDetail = false;
    try {
      const payload = await res.json();
      if (typeof payload.detail === "string") {
        message = payload.detail;
        hasDetail = true;
      } else if (Array.isArray(payload.detail)) {
        message = payload.detail.map((d: any) => d.msg).join(", ");
        hasDetail = true;
      }
    } catch {
      // ignore non-json errors (e.g. Render/Cloudflare proxy responses)
    }
    if (!hasDetail) {
      if (res.status === 429) {
        message = "Server is waking up from sleep. Please wait 5 seconds and tap Retry.";
      } else if (res.status === 502 || res.status === 503 || res.status === 504) {
        message = "Server is waking up. Please wait 15–20 seconds and tap Retry.";
      }
    }
    throw new ApiError(message, res.status);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
  transientAttempt = 0
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  // Deduplicate identical concurrent GET requests so screens never send duplicate hits
  if (method === "GET" && transientAttempt === 0) {
    const existing = inFlightGets.get(path);
    if (existing) return existing as Promise<T>;
    const p = executeRequest<T>(path, options, retryOn401, 0).finally(() => {
      inFlightGets.delete(path);
    });
    inFlightGets.set(path, p);
    return p;
  }
  return executeRequest<T>(path, options, retryOn401, transientAttempt);
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== "") {
      qs.append(key, String(val));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : "";
}

async function downloadAndShareReport(path: string, fallbackName: string) {
  const base = await getApiBaseUrl();
  let token = await getAccessToken();
  const targetUri = `${FileSystem.documentDirectory}${fallbackName}`;

  let result = await FileSystem.downloadAsync(`${base}${path}`, targetUri, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (result.status === 401 && (await tryRefreshToken()) === "ok") {
    token = await getAccessToken();
    result = await FileSystem.downloadAsync(`${base}${path}`, targetUri, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  }

  if (result.status !== 200) {
    throw new ApiError("Could not download report file", result.status);
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(result.uri);
  }
  return result.uri;
}

export const mobileApi = {
  // Auth & Mobile OTP
  sendOtp: (body: {
    mobile_number: string;
    purpose: "REGISTER" | "LOGIN" | "FORGOT_PASSWORD" | "VERIFY_MOBILE";
  }) => request<OtpSendResponse>("/auth/otp/send", { method: "POST", body: JSON.stringify(body) }, false),
  verifyOtp: (body: {
    mobile_number: string;
    otp: string;
    purpose: "REGISTER" | "LOGIN" | "FORGOT_PASSWORD" | "VERIFY_MOBILE";
  }) => request<OtpVerifyResponse>("/auth/otp/verify", { method: "POST", body: JSON.stringify(body) }, false),
  registerWithOtp: (body: {
    full_name: string;
    mobile_number: string;
    email?: string;
    password: string;
    verification_token?: string;
    otp?: string;
  }) => request<TokenResponse>("/auth/register-otp", { method: "POST", body: JSON.stringify(body) }, false),
  register: (body: { full_name: string; email: string; password: string; mobile_number?: string }) =>
    request<TokenResponse>("/auth/register", { method: "POST", body: JSON.stringify(body) }, false),
  login: (body: { email?: string; mobile_number?: string; identifier?: string; password: string }) =>
    request<TokenResponse>("/auth/login", { method: "POST", body: JSON.stringify(body) }, false),
  loginWithOtp: (body: { mobile_number: string; otp?: string; verification_token?: string }) =>
    request<TokenResponse>("/auth/login-otp", { method: "POST", body: JSON.stringify(body) }, false),
  resetPasswordWithOtp: (body: {
    mobile_number: string;
    verification_token?: string;
    otp?: string;
    new_password: string;
    confirm_password: string;
  }) =>
    request<{ message: string }>(
      "/auth/reset-password-otp",
      { method: "POST", body: JSON.stringify(body) },
      false
    ),
  verifyMobile: (body: { mobile_number: string; otp?: string; verification_token?: string }) =>
    request<User>("/auth/verify-mobile", { method: "POST", body: JSON.stringify(body) }),
  logout: () => request<{ message: string }>("/auth/logout", { method: "POST" }),
  me: () => request<User>("/auth/me"),
  forgotPassword: (email: string) =>
    request<{ message: string; reset_token?: string | null }>(
      "/auth/forgot-password",
      { method: "POST", body: JSON.stringify({ email }) },
      false
    ),
  resetPassword: (token: string, new_password: string) =>
    request<{ message: string }>(
      "/auth/reset-password",
      { method: "POST", body: JSON.stringify({ token, new_password }) },
      false
    ),

  // Dashboard & Categories
  getDashboard: (params: {
    month?: number;
    year?: number;
    start_date?: string;
    end_date?: string;
    category_id?: string;
  }) => request<DashboardResponse>(`/dashboard${buildQuery(params)}`),

  listCategories: (type?: TransactionType) =>
    request<Category[]>(`/categories${buildQuery({ type })}`),
  createCategory: (body: { name: string; type: TransactionType; color: string; icon?: string }) =>
    request<Category>("/categories", { method: "POST", body: JSON.stringify(body) }),
  deleteCategory: (id: string, reassign_to_other = false) =>
    request<{ message: string }>(
      `/categories/${id}${buildQuery({ reassign_to_other })}`,
      { method: "DELETE" }
    ),

  // Transactions
  listTransactions: (params: {
    search?: string;
    transaction_type?: TransactionType | "";
    category_id?: string;
    payment_mode?: string;
    start_date?: string;
    end_date?: string;
    month?: number;
    year?: number;
    sort_by?: "date" | "amount" | "created_at";
    sort_order?: "asc" | "desc";
    page?: number;
    page_size?: number;
  }) => request<TransactionListResponse>(`/transactions${buildQuery(params)}`),
  getTransaction: (id: string) => request<Transaction>(`/transactions/${id}`),
  createTransaction: (body: {
    transaction_type: TransactionType;
    title: string;
    amount: number;
    category_id: string;
    payment_mode?: string | null;
    transaction_date: string;
    notes?: string | null;
  }) => request<Transaction>("/transactions", { method: "POST", body: JSON.stringify(body) }),
  updateTransaction: (
    id: string,
    body: {
      transaction_type?: TransactionType;
      title?: string;
      amount?: number;
      category_id?: string;
      payment_mode?: string | null;
      transaction_date?: string;
      notes?: string | null;
    }
  ) => request<Transaction>(`/transactions/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteTransaction: (id: string) =>
    request<{ message: string }>(`/transactions/${id}`, { method: "DELETE" }),

  // Reports & Analytics
  getEnhancedAnalytics: (params: { month?: number; year?: number }) =>
    request<EnhancedAnalyticsResponse>(`/reports/analytics${buildQuery(params)}`),
  downloadReport: (
    type: "pdf/expense" | "pdf/income" | "pdf/summary" | "excel" | "csv",
    params: { month?: number; year?: number }
  ) => {
    const ext = type.startsWith("pdf") ? "pdf" : type === "excel" ? "xlsx" : "csv";
    const cleanType = type.replace("/", "_");
    return downloadAndShareReport(
      `/reports/${type}${buildQuery(params)}`,
      `arthly_${cleanType}_${Date.now()}.${ext}`
    );
  },

  // Settings & Backups
  updateTheme: (body: { theme: "light" | "dark" }) =>
    request<UserSettings>("/settings/theme", { method: "PUT", body: JSON.stringify(body) }),
  updateProfile: (body: { full_name: string; email: string }) =>
    request<User>("/settings/profile", { method: "PUT", body: JSON.stringify(body) }),
  updateCurrency: (body: { currency_code: string; currency_symbol: string }) =>
    request<UserSettings>("/settings/currency", { method: "PUT", body: JSON.stringify(body) }),
  changePassword: (body: { current_password: string; new_password: string }) =>
    request<{ message: string }>("/settings/change-password", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  exportBackup: () =>
    downloadAndShareReport("/settings/export", `arthly_backup_${Date.now()}.json`),
  updateVoiceLanguage: (preferred_voice_language: "gu" | "en" | "hi" | "auto") =>
    request<UserSettings>("/settings/voice-language", {
      method: "PUT",
      body: JSON.stringify({ preferred_voice_language }),
    }),

  // Voice Expense Entry
  parseVoiceText: (data: { text: string; language?: string }) =>
    request<VoiceParseResponse>("/voice/parse", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  processVoiceAudio: (formData: FormData) =>
    request<VoiceParseResponse>("/voice/process-audio", {
      method: "POST",
      body: formData,
    }),
  confirmVoiceTransactions: (data: VoiceConfirmRequest) =>
    request<{ message: string; created_count: number; entry_id: string }>("/voice/confirm", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  getVoiceHistory: (limit = 20) => request<VoiceEntryHistory[]>(`/voice/history?limit=${limit}`),

  // Bank Statement Reconciliation
  uploadBankStatement: (formData: FormData) =>
    request<ReconciliationSession>("/reconciliation/upload", {
      method: "POST",
      body: formData,
    }),
  getReconciliationSessions: () => request<ReconciliationSession[]>("/reconciliation/sessions"),
  updateMatchAction: (
    matchId: string,
    body: { action: string; category_id?: string; notes?: string }
  ) =>
    request<ReconciliationMatch>(`/reconciliation/matches/${matchId}/action`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  downloadReconciliationReport: (sessionId: string, format: "pdf" | "excel" | "csv") => {
    const ext = format === "pdf" ? "pdf" : format === "excel" ? "xlsx" : "csv";
    return downloadAndShareReport(
      `/reconciliation/sessions/${sessionId}/report/${format}`,
      `reconciliation_${Date.now()}.${ext}`
    );
  },

  // Savings Dashboard & Goals
  getSavingsDashboard: (params: { month?: number; year?: number }) =>
    request<SavingsDashboardResponse>(`/savings/dashboard${buildQuery(params)}`),
  listSavingsGoals: () => request<SavingsGoal[]>("/savings/goals"),
  createSavingsGoal: (body: {
    name: string;
    target_amount: number;
    current_amount?: number;
    target_date: string;
    icon?: string;
    color?: string;
    notes?: string;
  }) => request<SavingsGoal>("/savings/goals", { method: "POST", body: JSON.stringify(body) }),
  updateSavingsGoal: (
    goalId: string,
    body: {
      name?: string;
      target_amount?: number;
      target_date?: string;
      status?: "ACTIVE" | "COMPLETED" | "PAUSED";
      color?: string;
      notes?: string;
    }
  ) =>
    request<SavingsGoal>(`/savings/goals/${goalId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  contributeToGoal: (
    goalId: string,
    body: { amount: number; contribution_date?: string; notes?: string }
  ) =>
    request<SavingsGoal>(`/savings/goals/${goalId}/contribute`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteSavingsGoal: (goalId: string) =>
    request<{ message: string }>(`/savings/goals/${goalId}`, { method: "DELETE" }),

  // Budgets & Expense Limit Alerts
  getBudgets: (params: { month?: number; year?: number }) =>
    request<BudgetPeriodSummary>(`/budgets${buildQuery(params)}`),
  upsertBudget: (body: {
    category_id: string | null;
    month: number;
    year: number;
    limit_amount: number;
  }) => request<BudgetItem>("/budgets", { method: "POST", body: JSON.stringify(body) }),
  deleteBudget: (budgetId: string) =>
    request<{ message: string }>(`/budgets/${budgetId}`, { method: "DELETE" }),
  getBudgetHistory: (months = 6) =>
    request<BudgetHistoryItem[]>(`/budgets/history?months=${months}`),
  copyPreviousBudgets: (month: number, year: number) =>
    request<{ message: string; copied: number }>(
      `/budgets/copy-previous${buildQuery({ month, year })}`,
      { method: "POST" }
    ),

  // Notifications & Preferences
  listNotifications: (unreadOnly = false, limit = 200) =>
    request<NotificationListResponse>(
      `/notifications${buildQuery({ unread_only: unreadOnly, limit })}`
    ),
  markNotificationRead: (id: string) =>
    request<AppNotification>(`/notifications/${id}/read`, { method: "PUT" }),
  markAllNotificationsRead: () =>
    request<{ message: string; updated: number }>("/notifications/read-all", { method: "PUT" }),
  deleteNotification: (id: string) =>
    request<{ message: string }>(`/notifications/${id}`, { method: "DELETE" }),
  getNotificationPreferences: () => request<NotificationPreferences>("/notifications/preferences"),
  updateNotificationPreferences: (body: Partial<NotificationPreferences>) =>
    request<NotificationPreferences>("/notifications/preferences", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  checkSmartReminders: () =>
    request<{ new_reminders_count: number; notifications: AppNotification[] }>(
      "/notifications/check-reminders",
      { method: "POST" }
    ),
  sendTestNotification: () =>
    request<{ message: string; notification: AppNotification | null }>("/notifications/test", {
      method: "POST",
    }),
  syncNotificationReceipts: () =>
    request<{ checked: number; confirmed: number; failed: number; invalid_tokens: number }>(
      "/notifications/sync-receipts",
      { method: "POST" }
    ),

  // Payment Screenshot AI/OCR
  analyzeScreenshot: (formData: FormData) =>
    request<ScreenshotAnalyzeResponse>("/screenshots/analyze", {
      method: "POST",
      body: formData,
    }),
  confirmScreenshot: (
    screenshotId: string,
    body: {
      title: string;
      amount: number;
      category_name: string;
      transaction_type?: TransactionType;
      transaction_date: string;
      payment_mode: string;
      transaction_id?: string | null;
      notes?: string | null;
    }
  ) =>
    request<Transaction>(`/screenshots/${screenshotId}/confirm`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  discardScreenshot: (screenshotId: string) =>
    request<{ message: string }>(`/screenshots/${screenshotId}/discard`, { method: "POST" }),
  getScreenshotHistory: () => request<PaymentScreenshotRecord[]>("/screenshots/history"),

  // Arthly AI Assistant
  listAIConversations: () => request<AIConversation[]>("/ai/conversations"),
  createAIConversation: (body?: { title?: string; language?: "en" | "gu" | "hi" | "auto" }) =>
    request<AIConversation>("/ai/conversations", {
      method: "POST",
      body: JSON.stringify(body || { language: "en" }),
    }),
  getAIConversation: (conversationId: string) =>
    request<AIConversationDetail>(`/ai/conversations/${conversationId}`),
  deleteAIConversation: (conversationId: string) =>
    request<{ message: string; deleted_id: string }>(`/ai/conversations/${conversationId}`, {
      method: "DELETE",
    }),
  sendAIMessage: (
    conversationId: string,
    body: { content: string; language?: "en" | "gu" | "hi" | "auto" }
  ) =>
    request<AIMessageSendResponse>(`/ai/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Admin Panel
  getAdminDashboard: () => request<AdminDashboardStats>("/admin/dashboard"),
  getAdminUsers: (params?: { search?: string; status_filter?: string }) =>
    request<AdminUserItem[]>(`/admin/users${buildQuery(params || {})}`),
  updateAdminUserStatus: (userId: string, is_active: boolean) =>
    request<AdminUserItem>(`/admin/users/${userId}/status`, {
      method: "PUT",
      body: JSON.stringify({ is_active }),
    }),
  updateAdminUserRole: (userId: string, role: "USER" | "ADMIN") =>
    request<AdminUserItem>(`/admin/users/${userId}/role`, {
      method: "PUT",
      body: JSON.stringify({ role }),
    }),
  listSystemCategories: () => request<SystemCategoryItem[]>("/admin/categories"),
  createSystemCategory: (body: { name: string; type: TransactionType; color: string; icon?: string }) =>
    request<SystemCategoryItem>("/admin/categories", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteSystemCategory: (id: string) =>
    request<{ message: string }>(`/admin/categories/${id}`, { method: "DELETE" }),
  listAdminAnnouncements: () => request<AdminAnnouncementItem[]>("/admin/announcements"),
  createAdminAnnouncement: (body: { title: string; message: string; severity: string }) =>
    request<AdminAnnouncementItem>("/admin/announcements", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listAdminConfigs: () => request<AppConfigItem[]>("/admin/configs"),
  updateAdminConfig: (key: string, value: string) =>
    request<AppConfigItem>(`/admin/configs/${key}`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    }),
  adminResetUserPassword: (userId: string) =>
    request<AdminResetPasswordResponse>(`/admin/users/${userId}/reset-password`, { method: "POST" }),
  adminDeleteUser: (userId: string) =>
    request<{ message: string }>(`/admin/users/${userId}`, { method: "DELETE" }),
  adminListTransactions: (params?: { skip?: number; limit?: number; type?: string; search?: string }) =>
    request<AdminTransactionRecordOut[]>(`/admin/records/transactions${buildQuery(params || {})}`),
  adminDeleteTransaction: (txId: string) =>
    request<{ message: string }>(`/admin/records/transactions/${txId}`, { method: "DELETE" }),
  adminListBudgets: (params?: { skip?: number; limit?: number }) =>
    request<AdminBudgetRecordOut[]>(`/admin/records/budgets${buildQuery(params || {})}`),
  adminDeleteBudget: (budgetId: string) =>
    request<{ message: string }>(`/admin/records/budgets/${budgetId}`, { method: "DELETE" }),
};
