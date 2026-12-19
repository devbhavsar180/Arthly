"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Plus,
  History,
  Send,
  Trash2,
  X,
  ScanLine,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  MessageSquare,
  Languages,
  ArrowUpRight,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency, getTodayIso, PAYMENT_MODES } from "@/lib/format";
import { optimizeScreenshotForUpload } from "@/lib/image-optimize";
import {
  AIChatLanguage,
  AIConversation,
  AIMessage,
  ScreenshotAnalyzeResponse,
  TransactionType,
} from "@/types";

const MAX_QUESTIONS = 15;
const LIMIT_BANNER_TEXT =
  "You have reached the 15-message limit for this chat. Start a new chat to continue.";

const SUGGESTED_QUESTIONS = [
  "How much did I spend this month?",
  "Where is my money going?",
  "What is my highest spending category?",
  "Compare my monthly expenses.",
];

const LANGUAGE_OPTIONS: { code: AIChatLanguage; label: string }[] = [
  { code: "en", label: "English" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "hi", label: "हिंदी" },
  { code: "auto", label: "Auto" },
];

function formatActivityDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

const MessageBubble = React.memo(function MessageBubble({
  message,
}: {
  message: AIMessage;
}) {
  const isUser = message.role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap shadow-2xs ${
          isUser
            ? "bg-brand-600 text-white rounded-br-md"
            : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 rounded-bl-md"
        }`}
      >
        {!isUser && (
          <div className="flex items-center gap-1.5 mb-1.5 text-[11px] font-semibold text-brand-600 dark:text-brand-400">
            <Sparkles className="w-3 h-3" />
            <span>Arthly AI</span>
          </div>
        )}
        <div>{message.content}</div>
        <div
          className={`mt-1.5 text-[10px] ${
            isUser
              ? "text-blue-100 text-right"
              : "text-slate-400 dark:text-slate-500 flex items-center justify-between gap-3"
          }`}
        >
          <span>{formatActivityDate(message.created_at)}</span>
          {!isUser && message.language && (
            <span className="uppercase font-semibold">{message.language}</span>
          )}
        </div>
      </div>
    </div>
  );
});

const HistoryItem = React.memo(function HistoryItem({
  conv,
  isActive,
  onSelect,
  onDelete,
}: {
  conv: AIConversation;
  isActive: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(conv.id)}
      className={`w-full text-left p-3 rounded-xl border transition group flex items-start justify-between gap-2 ${
        isActive
          ? "bg-brand-50 dark:bg-brand-950/60 border-brand-200 dark:border-brand-800"
          : "bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70"
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p
            className={`text-xs font-semibold truncate ${
              isActive
                ? "text-brand-700 dark:text-brand-300"
                : "text-slate-800 dark:text-slate-100"
            }`}
          >
            {conv.title || "New Chat"}
          </p>
          {isActive && (
            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-brand-600 text-white shrink-0">
              Current
            </span>
          )}
        </div>
        {conv.last_message_preview && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {conv.last_message_preview}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-slate-400 dark:text-slate-500">
          <span>{formatActivityDate(conv.last_activity_at)}</span>
          <span
            className={`font-semibold tabular-nums ${
              conv.limit_reached
                ? "text-amber-600 dark:text-amber-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            {conv.user_message_count}/{conv.max_user_messages || MAX_QUESTIONS}
          </span>
        </div>
      </div>
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => onDelete(conv.id, e)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            onDelete(conv.id, e as unknown as React.MouseEvent);
          }
        }}
        title="Delete conversation"
        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition shrink-0"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </span>
    </button>
  );
});

export default function ArthlyAIAssistantPage() {
  const { currencySymbol, currencyCode } = useAuth();

  // ALWAYS open on a fresh New Chat screen (never auto-load previous conversation)
  const [activeConv, setActiveConv] = useState<AIConversation | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  // Language defaults to English ("en") for every new chat
  const [selectedLang, setSelectedLang] = useState<AIChatLanguage>("en");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [error, setError] = useState("");
  const [statusNotice, setStatusNotice] = useState("");

  // Inline screenshot scanning state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanningShot, setScanningShot] = useState(false);
  const [shotAnalysis, setShotAnalysis] = useState<ScreenshotAnalyzeResponse | null>(null);
  const [shotTitle, setShotTitle] = useState("");
  const [shotAmount, setShotAmount] = useState("");
  const [shotCategory, setShotCategory] = useState("Others");
  const [shotType, setShotType] = useState<TransactionType>("EXPENSE");
  const [shotDate, setShotDate] = useState(getTodayIso());
  const [shotMode, setShotMode] = useState("UPI");
  const [shotRefId, setShotRefId] = useState("");
  const [shotNotes, setShotNotes] = useState("");
  const [confirmingShot, setConfirmingShot] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const userQuestionCount = activeConv?.user_message_count ?? 0;
  const limitReached = Boolean(activeConv?.limit_reached || userQuestionCount >= MAX_QUESTIONS);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await api.listAIConversations();
      setConversations(list);
    } catch {
      // non-fatal background refresh
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // Load ONLY the history list metadata on mount — NEVER auto-open the latest chat!
  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  // Smooth auto-scroll on new messages or inline screenshot card
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending, shotAnalysis]);

  const handleStartNewChat = useCallback(() => {
    setActiveConv(null);
    setMessages([]);
    setSelectedLang("en"); // Reset new chat to English default
    setInput("");
    setError("");
    setStatusNotice("");
    setShotAnalysis(null);
    setHistoryOpen(false);
    inputRef.current?.focus();
  }, []);

  const handleOpenConversation = useCallback(async (id: string) => {
    setChatLoading(true);
    setError("");
    setStatusNotice("");
    setShotAnalysis(null);
    try {
      const detail = await api.getAIConversation(id);
      setActiveConv(detail);
      setMessages(detail.messages || []);
      const lang = detail.language as AIChatLanguage;
      setSelectedLang(lang === "en" || lang === "gu" || lang === "hi" ? lang : "en");
      setHistoryOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load conversation.");
    } finally {
      setChatLoading(false);
    }
  }, []);

  const handleDeleteConversation = useCallback(
    async (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      try {
        await api.deleteAIConversation(id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeConv?.id === id) {
          handleStartNewChat();
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to delete conversation.");
      }
    },
    [activeConv?.id, handleStartNewChat]
  );

  const handleSend = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text || sendingRef.current) return;
      if (limitReached) {
        setError(LIMIT_BANNER_TEXT);
        return;
      }

      sendingRef.current = true;
      setSending(true);
      setError("");
      setStatusNotice("");
      setInput("");

      try {
        let conv = activeConv;
        // Lazily create a fresh conversation on the first user question so empty screens never clutter History
        if (!conv) {
          conv = await api.createAIConversation({
            language: selectedLang === "auto" ? "en" : selectedLang,
          });
          setActiveConv(conv);
        }

        const res = await api.sendAIMessage(conv.id, {
          content: text,
          // Let backend auto-detect Gujarati/Hindi from actual message when user is in "auto" or "en" default
          language: selectedLang === "en" ? "auto" : selectedLang,
        });

        setActiveConv(res.conversation);
        setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
        if (
          res.assistant_message.language === "gu" ||
          res.assistant_message.language === "hi" ||
          res.assistant_message.language === "en"
        ) {
          setSelectedLang(res.assistant_message.language as AIChatLanguage);
        }
        await refreshHistory();
      } catch (err) {
        setInput(text);
        if (err instanceof ApiError && err.status === 429) {
          setError(LIMIT_BANNER_TEXT);
          if (activeConv) {
            setActiveConv({
              ...activeConv,
              user_message_count: MAX_QUESTIONS,
              remaining_questions: 0,
              limit_reached: true,
            });
          }
        } else if (err instanceof ApiError && err.status === 404) {
          setError(
            "Arthly AI endpoint was not found on this server. Make sure the latest backend is deployed or pointing to your local server."
          );
        } else {
          setError(err instanceof ApiError ? err.message : "Failed to get response from Arthly AI.");
        }
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [activeConv, input, limitReached, refreshHistory, selectedLang]
  );

  const handleScreenshotAttach = async (file: File | null) => {
    if (!file) return;
    setScanningShot(true);
    setError("");
    setStatusNotice("");
    try {
      const optimized = await optimizeScreenshotForUpload(file);
      const fd = new FormData();
      fd.append("file", optimized);
      const res = await api.analyzeScreenshot(fd);
      setShotAnalysis(res);
      const s = res.screenshot;
      setShotTitle(s.merchant_name || s.payment_description || "Payment");
      setShotAmount(s.extracted_amount != null ? String(s.extracted_amount) : "");
      setShotCategory(s.extracted_category || "Others");
      setShotType(s.transaction_type || "EXPENSE");
      setShotDate(s.extracted_date || getTodayIso());
      setShotMode(s.payment_mode || "UPI");
      setShotRefId(s.upi_transaction_id || "");
      setShotNotes(s.payment_description || "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to scan payment screenshot.");
    } finally {
      setScanningShot(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleConfirmShot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shotAnalysis) return;
    const amt = Number(shotAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Please confirm a valid positive transaction amount before saving.");
      return;
    }
    setConfirmingShot(true);
    setError("");
    try {
      const tx = await api.confirmScreenshot(shotAnalysis.screenshot.id, {
        title: shotTitle.trim() || "Payment",
        amount: amt,
        category_name: shotCategory || "Others",
        transaction_type: shotType,
        transaction_date: shotDate || getTodayIso(),
        payment_mode: shotMode,
        transaction_id: shotRefId.trim() || null,
        notes: shotNotes.trim() || null,
      });
      setShotAnalysis(null);
      setStatusNotice(
        `Saved ${tx.transaction_type.toLowerCase()} "${tx.title}" (${formatCurrency(
          tx.amount,
          currencySymbol,
          currencyCode
        )}) under ${tx.category_name}.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save transaction.");
    } finally {
      setConfirmingShot(false);
    }
  };

  const handleDiscardShot = async () => {
    if (!shotAnalysis) return;
    try {
      await api.discardScreenshot(shotAnalysis.screenshot.id);
    } catch {
      // ignore
    }
    setShotAnalysis(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <AppShell>
      <div className="flex flex-col lg:flex-row gap-4 h-[calc(100vh-8.5rem)] min-h-[560px]">
        {/* Desktop Chat History Sidebar */}
        <aside className="hidden lg:flex flex-col w-72 shrink-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
            <button
              type="button"
              onClick={handleStartNewChat}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-xs transition"
            >
              <Plus className="w-4 h-4" />
              New Chat
            </button>
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              <span className="flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                Chat History
              </span>
              <span className="tabular-nums">{conversations.length}/10</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {historyLoading && conversations.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">Loading history...</p>
            ) : conversations.length === 0 ? (
              <div className="text-center py-8 px-3">
                <MessageSquare className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No previous chats yet. Latest 10 conversations are saved here.
                </p>
              </div>
            ) : (
              conversations.map((c) => (
                <HistoryItem
                  key={c.id}
                  conv={c}
                  isActive={activeConv?.id === c.id}
                  onSelect={handleOpenConversation}
                  onDelete={handleDeleteConversation}
                />
              ))
            )}
          </div>
        </aside>

        {/* Mobile History Drawer */}
        {historyOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
              onClick={() => setHistoryOpen(false)}
            />
            <div className="relative w-80 max-w-[88vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col z-10 shadow-xl">
              <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-brand-600" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Chat History ({conversations.length}/10)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleStartNewChat}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  New Chat
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {conversations.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">No previous chats yet.</p>
                ) : (
                  conversations.map((c) => (
                    <HistoryItem
                      key={c.id}
                      conv={c}
                      isActive={activeConv?.id === c.id}
                      onSelect={handleOpenConversation}
                      onDelete={handleDeleteConversation}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main Chat Panel */}
        <section className="flex-1 min-w-0 flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card overflow-hidden">
          {/* Chat Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-brand-600 flex items-center justify-center text-white shrink-0 shadow-xs">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {activeConv ? activeConv.title : "Arthly AI Assistant"}
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Real-time insights from your Arthly data
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums ${
                  limitReached
                    ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
                title="Questions used in this chat"
              >
                {userQuestionCount}/{MAX_QUESTIONS}
              </span>

              <div className="hidden sm:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-0.5">
                <Languages className="w-3.5 h-3.5 text-slate-400 ml-1.5" />
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setSelectedLang(opt.code)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-lg transition ${
                      selectedLang === opt.code
                        ? "bg-white dark:bg-slate-900 text-brand-600 dark:text-brand-400 shadow-2xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <History className="w-3.5 h-3.5" />
                History
              </button>

              <button
                type="button"
                onClick={handleStartNewChat}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-brand-50 dark:bg-brand-950/60 hover:bg-brand-100 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 text-xs font-semibold border border-brand-100 dark:border-brand-900 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Chat</span>
              </button>
            </div>
          </div>

          {/* Mobile language switcher */}
          <div className="sm:hidden flex items-center gap-1 px-4 py-2 border-b border-slate-100 dark:border-slate-800 overflow-x-auto">
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setSelectedLang(opt.code)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg shrink-0 ${
                  selectedLang === opt.code
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Messages / Welcome Screen */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 bg-[#F8FAFC] dark:bg-slate-950/50">
            {chatLoading ? (
              <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce" />
                <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.15s]" />
                <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.3s]" />
                <span>Loading conversation...</span>
              </div>
            ) : messages.length === 0 && !shotAnalysis ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto py-8">
                <div className="w-14 h-14 rounded-2xl bg-brand-50 dark:bg-brand-950/60 border border-brand-100 dark:border-brand-900 flex items-center justify-center text-brand-600 dark:text-brand-400 mb-4 shadow-xs">
                  <Sparkles className="w-7 h-7" />
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                  How can I help you today?
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-md">
                  Ask about your monthly expenses, categories, merchant spending (Zepto, Uber, Rapido),
                  or attach a payment screenshot to scan quickly.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full mt-6">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sending}
                      onClick={() => handleSend(q)}
                      className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-brand-400 dark:hover:border-brand-600 hover:bg-brand-50/40 dark:hover:bg-brand-950/30 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 transition shadow-2xs disabled:opacity-50"
                    >
                      <span>{q}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <MessageBubble key={msg.id} message={msg} />
                ))}
              </>
            )}

            {/* Inline loading bubble (no full-screen spinner) */}
            {(sending || scanningShot) && (
              <div className="flex justify-start">
                <div className="bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl rounded-bl-md px-4 py-3 text-xs text-slate-500 dark:text-slate-300 flex items-center gap-2 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce" />
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.15s]" />
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.3s]" />
                  <span>
                    {scanningShot ? "Scanning screenshot..." : "Analyzing your Arthly records..."}
                  </span>
                </div>
              </div>
            )}

            {/* Inline Screenshot Confirmation Card (never auto-saved!) */}
            {shotAnalysis && (
              <form
                onSubmit={handleConfirmShot}
                className="max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-brand-200 dark:border-brand-800 shadow-card p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ScanLine className="w-4 h-4 text-brand-600" />
                      Confirm Scanned Transaction
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {shotAnalysis.screenshot.payment_app || "UPI"}
                      {shotAnalysis.screenshot.extracted_time
                        ? ` · ${shotAnalysis.screenshot.extracted_time}`
                        : ""}
                      {shotAnalysis.processing_time_ms != null
                        ? ` · ${shotAnalysis.processing_time_ms} ms`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      shotAnalysis.requires_attention
                        ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-sage-50 text-sage-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    }`}
                  >
                    {shotAnalysis.requires_attention ? "Confirm Details" : "Ready"}
                  </span>
                </div>

                {shotAnalysis.confirmation_message && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{shotAnalysis.confirmation_message}</span>
                  </div>
                )}

                {shotAnalysis.screenshot.is_duplicate && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-200">
                    <strong>Possible Duplicate:</strong> {shotAnalysis.screenshot.duplicate_reason}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Merchant / Title
                    </label>
                    <input
                      type="text"
                      required
                      value={shotTitle}
                      onChange={(e) => setShotTitle(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Amount ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      required
                      min="0.01"
                      step="0.01"
                      value={shotAmount}
                      onChange={(e) => setShotAmount(e.target.value)}
                      placeholder="Enter amount"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Category
                    </label>
                    <select
                      value={shotCategory}
                      onChange={(e) => setShotCategory(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      {shotAnalysis.available_categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Type
                    </label>
                    <select
                      value={shotType}
                      onChange={(e) => setShotType(e.target.value as TransactionType)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="EXPENSE">Expense</option>
                      <option value="INCOME">Income</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Date
                    </label>
                    <input
                      type="date"
                      required
                      value={shotDate}
                      onChange={(e) => setShotDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div className="col-span-2 grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Payment Mode
                      </label>
                      <select
                        value={shotMode}
                        onChange={(e) => setShotMode(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                      >
                        {PAYMENT_MODES.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Ref / UTR
                      </label>
                      <input
                        type="text"
                        value={shotRefId}
                        onChange={(e) => setShotRefId(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDiscardShot}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Discard
                  </button>
                  <button
                    type="submit"
                    disabled={confirmingShot}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-sage-600 hover:bg-sage-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {confirmingShot ? "Saving..." : "Confirm & Save"}
                  </button>
                </div>
              </form>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Alerts / Limit Banner */}
          {statusNotice && (
            <div className="mx-4 mt-2 p-2.5 rounded-xl bg-sage-50 dark:bg-emerald-950/40 border border-sage-200 dark:border-emerald-800 text-xs text-sage-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="flex-1">{statusNotice}</span>
              <button type="button" onClick={() => setStatusNotice("")}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {error && !limitReached && (
            <div className="mx-4 mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError("")}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {limitReached && (
            <div className="mx-4 mt-2 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200 font-medium">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{LIMIT_BANNER_TEXT}</span>
              </div>
              <button
                type="button"
                onClick={handleStartNewChat}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New Chat
              </button>
            </div>
          )}

          {/* Input Bar */}
          <div className="p-3 sm:p-4 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleScreenshotAttach(e.target.files?.[0] || null)}
              />
              <button
                type="button"
                disabled={scanningShot}
                onClick={() => fileInputRef.current?.click()}
                title="Scan payment screenshot"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-brand-600 disabled:opacity-50 shrink-0 transition"
              >
                <ScanLine className="w-4 h-4" />
              </button>

              <textarea
                ref={inputRef}
                rows={1}
                disabled={limitReached || sending}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  limitReached
                    ? "15-message limit reached. Start a New Chat."
                    : "Ask about expenses, income, categories, Zepto, Rapido, or compare months..."
                }
                className="flex-1 max-h-28 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-ivory dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 resize-none"
              />

              <button
                type="button"
                disabled={limitReached || sending || !input.trim()}
                onClick={() => handleSend()}
                className="p-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-50 shrink-0 transition shadow-xs"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
