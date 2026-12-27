/**
 * Fast client-side UPI QR validator before calling backend `/api/v1/payments/parse-qr`.
 */
export interface ClientUpiQrResult {
  isValidUpi: boolean;
  qrType: "STATIC" | "DYNAMIC" | "INVALID";
  merchantName: string | null;
  merchantUpiId: string | null;
  merchantCode: string | null;
  amount: number | null;
  currency: string;
  note: string | null;
  error?: string;
}

const VPA_RE = /^[a-zA-Z0-9._\-]{2,128}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/;

export function quickParseUpiQr(raw: string): ClientUpiQrResult {
  const trimmed = (raw || "").trim();
  if (!trimmed.toLowerCase().startsWith("upi://pay")) {
    return {
      isValidUpi: false,
      qrType: "INVALID",
      merchantName: null,
      merchantUpiId: null,
      merchantCode: null,
      amount: null,
      currency: "INR",
      note: null,
      error: "Not a valid UPI payment QR code.",
    };
  }

  const queryPart = trimmed.includes("?") ? trimmed.slice(trimmed.indexOf("?") + 1) : "";
  const params = new URLSearchParams(queryPart);
  const pa = (params.get("pa") || params.get("PA") || "").trim();
  if (!VPA_RE.test(pa)) {
    return {
      isValidUpi: false,
      qrType: "INVALID",
      merchantName: null,
      merchantUpiId: null,
      merchantCode: null,
      amount: null,
      currency: "INR",
      note: null,
      error: "QR code does not contain a valid payee UPI ID.",
    };
  }

  const pn = (params.get("pn") || params.get("PN") || "").trim() || pa.split("@")[0];
  const mc = (params.get("mc") || params.get("MC") || "").trim() || null;
  const tn = (params.get("tn") || params.get("TN") || "").trim() || null;
  const cu = (params.get("cu") || params.get("CU") || "INR").trim().toUpperCase();
  const rawAm = (params.get("am") || params.get("AM") || "").trim();

  let amount: number | null = null;
  if (rawAm) {
    const n = Number(rawAm.replace(/,/g, ""));
    if (Number.isFinite(n) && n > 0 && n <= 10_000_000) {
      amount = Number(n.toFixed(2));
    }
  }

  return {
    isValidUpi: true,
    qrType: amount !== null ? "DYNAMIC" : "STATIC",
    merchantName: pn,
    merchantUpiId: pa.toLowerCase(),
    merchantCode: mc,
    amount,
    currency: cu,
    note: tn,
  };
}
