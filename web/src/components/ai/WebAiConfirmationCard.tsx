"use client";

import React, { useMemo, useState } from "react";
import { Check, CheckCircle2, Edit3, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { PAYMENT_MODES } from "@/lib/format";
import { AiTransactionDraft, Category, TransactionType } from "@/types";

export function WebAiConfirmationCard({
  draft,
  categories,
  currencySymbol,
  onConfirmed,
}: {
  draft: AiTransactionDraft;
  categories: Category[];
  currencySymbol: string;
  onConfirmed?: (message: string) => void;
}) {
  const isDeleteDraft = draft.action_kind === "DELETE_TRANSACTION";
  const [status, setStatus] = useState<"PENDING" | "CONFIRMED" | "CANCELLED">(draft.status);
  const [txType, setTxType] = useState<TransactionType>(draft.transaction_type);
  const [title, setTitle] = useState(draft.title);
  const [amount, setAmount] = useState(draft.amount > 0 ? String(draft.amount) : "");
  const [categoryName, setCategoryName] = useState(draft.category_name || "Other");
  const [txDate, setTxDate] = useState(draft.transaction_date);
  const [paymentMode, setPaymentMode] = useState(draft.payment_mode || "UPI");
  const [editing, setEditing] = useState(!isDeleteDraft && draft.amount <= 0);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  const filteredCats = useMemo(() => {
    const matches = categories.filter((c) => c.type === txType);
    return matches.length > 0 ? matches : categories;
  }, [categories, txType]);

  const handleConfirm = async () => {
    setErrMsg("");
    if (isDeleteDraft) {
      setBusy(true);
      try {
        const res = await api.aiConfirmAction(draft.draft_id);
        setStatus("CONFIRMED");
        onConfirmed?.(res.message);
      } catch (err) {
        setErrMsg(err instanceof ApiError ? err.message : "Delete failed.");
      } finally {
        setBusy(false);
      }
      return;
    }

    const numAmt = parseFloat(amount);
    if (!title.trim()) {
      setErrMsg("Title is required.");
      return;
    }
    if (isNaN(numAmt) || numAmt <= 0) {
      setErrMsg("Enter a valid amount greater than 0.");
      setEditing(true);
      return;
    }

    setBusy(true);
    try {
      const cat = filteredCats.find(
        (c) => c.name.trim().toLowerCase() === categoryName.trim().toLowerCase()
      );
      const res = await api.aiConfirmExpense({
        draft_id: draft.draft_id,
        idempotency_key: draft.idempotency_key,
        transaction_type: txType,
        title: title.trim(),
        amount: numAmt,
        category_id: cat?.id || null,
        category_name: categoryName.trim(),
        payment_mode: paymentMode,
        transaction_date: txDate,
        notes: draft.notes,
        original_text: draft.title,
      });
      setStatus("CONFIRMED");
      setEditing(false);
      onConfirmed?.(res.message);
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : "Failed to save transaction.");
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    setBusy(true);
    try {
      const res = await api.aiUndoAction(draft.draft_id);
      setStatus("CANCELLED");
      onConfirmed?.(res.message);
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : "Could not undo.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await api.aiCancelDraft(draft.draft_id);
      setStatus("CANCELLED");
    } catch {
      setStatus("CANCELLED");
    } finally {
      setBusy(false);
    }
  };

  if (status === "CONFIRMED") {
    return (
      <div className="mt-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            {isDeleteDraft ? `Deleted: ${title}` : `Saved: ${title} (${categoryName})`}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
            {currencySymbol}
            {amount}
          </span>
          {!isDeleteDraft && (
            <button
              type="button"
              onClick={handleUndo}
              disabled={busy}
              className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-emerald-300 text-[11px] font-bold text-slate-700 dark:text-slate-200"
            >
              Undo
            </button>
          )}
        </div>
      </div>
    );
  }

  if (status === "CANCELLED") {
    return (
      <div className="mt-3 p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-500">
        Cancelled / Undone: {title}
      </div>
    );
  }

  return (
    <div className={`mt-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border ${isDeleteDraft ? "border-rose-300 dark:border-rose-800" : "border-slate-200 dark:border-slate-700"} space-y-3`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
          {isDeleteDraft
            ? "Confirm Delete Transaction"
            : `Confirm ${txType === "INCOME" ? "Income" : "Expense"}`}
        </span>
        {!isDeleteDraft && (
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 text-xs font-semibold"
          >
            <Edit3 className="w-3.5 h-3.5" />
            {editing ? "Collapse" : "Edit Details"}
          </button>
        )}
      </div>

      {!editing ? (
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">{title}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {categoryName} · {paymentMode} · {txDate}
            </p>
          </div>
          <p className="text-base font-extrabold text-slate-900 dark:text-white">
            {currencySymbol}
            {amount || "0"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Type</label>
            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value as TransactionType)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            >
              <option value="EXPENSE">EXPENSE</option>
              <option value="INCOME">INCOME</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Amount ({currencySymbol})
            </label>
            <input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Description</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Category</label>
            <select
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            >
              {filteredCats.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              {!filteredCats.some((c) => c.name.toLowerCase() === categoryName.toLowerCase()) && (
                <option value={categoryName}>{categoryName}</option>
              )}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Date</label>
            <input
              type="date"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Payment Mode</label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {errMsg && <p className="text-xs text-rose-600 font-semibold">{errMsg}</p>}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleCancel}
          disabled={busy}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold"
        >
          <X className="w-3.5 h-3.5" />
          Cancel
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg text-white text-xs font-bold disabled:opacity-60 ${
            isDeleteDraft ? "bg-rose-600 hover:bg-rose-700" : "bg-brand-600 hover:bg-brand-700"
          }`}
        >
          <Check className="w-3.5 h-3.5" />
          {busy ? "Working..." : isDeleteDraft ? "Confirm Delete" : "Confirm & Save"}
        </button>
      </div>
    </div>
  );
}
