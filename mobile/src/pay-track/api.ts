/**
 * Isolated API client for Arthly Pay & Track.
 * Reuses existing auth token storage & API base URL from `@/lib/api`.
 */
import { ApiError, getAccessToken, getApiBaseUrl } from "@/lib/api";
import {
  ConfirmExpenseResponse,
  DetectCategoryResponse,
  ParsedQrResponse,
  PayTrackSummaryResponse,
  PrepareIntentResponse,
  UpiTransactionRecord,
  VerifyTransactionResponse,
} from "./types";

async function payRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const base = await getApiBaseUrl();
  const token = await getAccessToken();
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { ...options, headers, signal: controller.signal });
  } catch (err: any) {
    throw new ApiError(
      err?.name === "AbortError"
        ? "Server is waking up. Please wait a moment and retry."
        : "Cannot reach Arthly server. Check your internet connection.",
      0
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const payload = await res.json();
      if (typeof payload.detail === "string") msg = payload.detail;
    } catch {
      // ignore non-json
    }
    throw new ApiError(msg, res.status);
  }
  return res.json();
}

export const payTrackApi = {
  getSummary: () => payRequest<PayTrackSummaryResponse>("/payments/summary"),
  parseQr: (qr_data: string) =>
    payRequest<ParsedQrResponse>("/payments/parse-qr", {
      method: "POST",
      body: JSON.stringify({ qr_data }),
    }),
  prepareIntent: (body: {
    merchant_name?: string | null;
    merchant_upi_id: string;
    merchant_code?: string | null;
    amount: number;
    currency?: string;
    transaction_note?: string | null;
    payment_method?: string;
    idempotency_key?: string;
    raw_qr?: string | null;
  }) =>
    payRequest<PrepareIntentResponse>("/payments/prepare-intent", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  recordCallback: (body: {
    upi_transaction_id: string;
    raw_response?: string | null;
    status?: string | null;
    txn_id?: string | null;
    txn_ref?: string | null;
    approval_ref_no?: string | null;
    response_code?: string | null;
    payment_method?: string | null;
  }) =>
    payRequest<UpiTransactionRecord>("/payments/upi-callback", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  importScreenshot: (formData: FormData) =>
    payRequest<{
      upi_transaction: UpiTransactionRecord;
      requires_attention: boolean;
      confirmation_message?: string | null;
      is_duplicate: boolean;
      duplicate_reason?: string | null;
    }>("/payments/import-transaction", { method: "POST", body: formData }),
  detectCategory: (body: {
    merchant_name?: string | null;
    merchant_upi_id?: string | null;
    merchant_code?: string | null;
    note?: string | null;
  }) =>
    payRequest<DetectCategoryResponse>("/payments/detect-category", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  confirmExpense: (body: {
    upi_transaction_id: string;
    merchant_name: string;
    amount: number;
    category_id: string;
    transaction_date?: string | null;
    payment_method?: string;
    transaction_reference?: string | null;
    notes?: string | null;
    learn_mapping?: boolean;
  }) =>
    payRequest<ConfirmExpenseResponse>("/payments/confirm-expense", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getHistory: (payment_status?: string) =>
    payRequest<UpiTransactionRecord[]>(
      `/payments/history${payment_status ? `?payment_status=${payment_status}` : ""}`
    ),
  getPendingVerification: () =>
    payRequest<UpiTransactionRecord[]>("/payments/pending-verification"),
  verifyTransaction: (upi_transaction_id: string) =>
    payRequest<VerifyTransactionResponse>("/payments/verify-transaction", {
      method: "POST",
      body: JSON.stringify({ upi_transaction_id }),
    }),
};
