export type UpiPaymentStatus =
  | "INITIATED"
  | "SUCCESS"
  | "FAILED"
  | "CANCELLED"
  | "PENDING"
  | "UNKNOWN";

export type UpiVerificationStatus =
  | "UNVERIFIED_CALLBACK"
  | "SCREENSHOT_REVIEWED"
  | "BANK_VERIFIED"
  | "NEEDS_REVIEW";

export type UpiDetectionSource = "UPI_INTENT" | "SCREENSHOT_IMPORT" | "MANUAL_ENTRY";

export interface InstalledUpiApp {
  packageName: string;
  appName: string;
  isGooglePay: boolean;
}

export interface ParsedQrResponse {
  is_valid_upi: boolean;
  qr_type: "STATIC" | "DYNAMIC" | "INVALID";
  merchant_name?: string | null;
  merchant_upi_id?: string | null;
  merchant_code?: string | null;
  amount?: number | null;
  currency: string;
  transaction_note?: string | null;
  reference_id?: string | null;
  is_likely_personal_vpa: boolean;
  warning?: string | null;
  suggested_category_id?: string | null;
  suggested_category_name?: string | null;
  category_confidence: number;
  category_reason?: string | null;
}

export interface PrepareIntentResponse {
  upi_transaction_id: string;
  upi_uri: string;
  upi_uri_no_amount?: string | null;
  transaction_reference: string;
  idempotency_key: string;
  payment_status: UpiPaymentStatus;
  verification_status: UpiVerificationStatus;
  is_likely_personal_vpa: boolean;
  warning?: string | null;
  suggested_category_id?: string | null;
  suggested_category_name?: string | null;
  category_confidence: number;
}

export interface UpiTransactionRecord {
  id: string;
  merchant_name?: string | null;
  merchant_upi_id?: string | null;
  merchant_code?: string | null;
  amount?: number | null;
  currency: string;
  transaction_date: string;
  transaction_reference?: string | null;
  upi_txn_id?: string | null;
  approval_ref_no?: string | null;
  response_code?: string | null;
  payment_method: string;
  payment_status: UpiPaymentStatus;
  verification_status: UpiVerificationStatus;
  detection_source: UpiDetectionSource;
  category_id?: string | null;
  category_name?: string | null;
  confidence_score: number;
  existing_expense_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayTrackSummaryResponse {
  total_upi_expenses: number;
  auto_categorized_count: number;
  pending_verification_count: number;
  failed_count: number;
  recent_transactions: UpiTransactionRecord[];
}

export interface ConfirmExpenseResponse {
  upi_transaction: UpiTransactionRecord;
  expense_id: string;
  expense_title: string;
  category_name: string;
  amount: number;
  already_saved: boolean;
  mapping_learned: boolean;
}

export interface VerifyTransactionResponse {
  upi_transaction_id: string;
  verification_status: UpiVerificationStatus;
  is_independently_verified: boolean;
  provider: string;
  message: string;
  next_steps: string[];
}

export interface DetectCategoryResponse {
  category_id?: string | null;
  category_name: string;
  confidence_score: number;
  reason: string;
  needs_confirmation: boolean;
}
