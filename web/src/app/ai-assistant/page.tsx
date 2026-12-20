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
  Volume2,
  Square,
  Copy,
  Check,
  TrendingUp,
  PieChart,
  BarChart3,
  Wallet,
  Mic,
  MicOff,
  User as UserIcon,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { AiComparisonCard, MonthlyComparisonData } from "@/components/ai/AiComparisonCard";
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

const SUGGESTED_CARDS = [
  {
    text: "How much did I spend this month?",
    sub: "Real-time monthly total & breakdown",
    icon: Wallet,
    accent: "text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400",
  },
  {
    text: "Where is my money going?",
    sub: "Category-wise spending analysis",
    icon: PieChart,
    accent: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400",
  },
  {
    text: "What is my highest spending category?",
    sub: "Pinpoint your top expense area",
    icon: TrendingUp,
    accent: "text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400",
  },
  {
    text: "Compare my monthly expenses.",
    sub: "This month vs previous month",
    icon: BarChart3,
    accent: "text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400",
  },
];

const LANGUAGE_OPTIONS: { code: AIChatLanguage; label: string }[] = [
  { code: "en", label: "English" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "hi", label: "हिंदी" },
  { code: "auto", label: "Auto" },
];

const LANG_TTS_MAP: Record<string, string> = {
  en: "en-IN",
  gu: "gu-IN",
  hi: "hi-IN",
};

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

function cleanSpeechText(text: string): string {
  return (text || "")
    .replace(/₹/g, "rupees ")
    .replace(/[•*_`#>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface TransactionDraft {
  title: string;
  amount: number;
  transaction_type: TransactionType;
  category_id: string | null;
  category_name: string;
  merchant_name?: string | null;
  transaction_date: string;
  payment_mode?: string | null;
  notes?: string | null;
  status?: string;
  idempotency_key: string;
}

const MessageBubble = React.memo(function MessageBubble({
  message,
  isSpeaking,
  onToggleSpeak,
  copiedId,
  onCopy,
  currencySymbol,
  currencyCode,
  draftStatus,
  confirmingDraftKey,
  onConfirmDraft,
  onCancelDraft,
}: {
  message: AIMessage;
  isSpeaking: boolean;
  onToggleSpeak: (msg: AIMessage) => void;
  copiedId: string | null;
  onCopy: (msg: AIMessage) => void;
  currencySymbol: string;
  currencyCode: string;
  draftStatus: Record<string, "saved" | "cancelled">;
  confirmingDraftKey: string | null;
  onConfirmDraft: (draft: TransactionDraft) => void;
  onCancelDraft: (key: string) => void;
}) {
  const isUser = message.role === "user";
  const isCopied = copiedId === message.id;
  const comparison = !isUser
    ? (message.metadata_json?.comparison as MonthlyComparisonData | undefined)
    : undefined;
  const draft = !isUser
    ? (message.metadata_json?.transaction_draft as TransactionDraft | undefined)
    : undefined;
  const draftState = draft ? draftStatus[draft.idempotency_key] : undefined;
  const isDraftConfirming = draft ? confirmingDraftKey === draft.idempotency_key : false;
  const isWideCard = Boolean(comparison || draft);

  return (
    <div
      className={`arthly-msg-in flex items-end gap-2.5 ${
        isUser ? "justify-end" : "justify-start"
      }`}
    >
      {!isUser && (
        <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs mb-1">
          <Sparkles className="w-3.5 h-3.5" />
        </div>
      )}

      <div
        className={`${
          isWideCard ? "w-full max-w-[92%] sm:max-w-[82%]" : "max-w-[85%] sm:max-w-[74%]"
        } rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap transition ${
          isUser
            ? "bg-gradient-to-br from-brand-600 to-brand-700 text-white rounded-br-md shadow-sm"
            : "bg-white dark:bg-slate-800/95 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80 rounded-bl-md shadow-card"
        }`}
      >
        {!isUser && (
          <div className="flex items-center justify-between gap-3 mb-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-700/70">
            <span className="text-[11px] font-bold text-brand-600 dark:text-brand-400 tracking-wide">
              Arthly AI
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onToggleSpeak(message)}
                title={isSpeaking ? "Stop speaking" : "Read answer aloud"}
                aria-label={isSpeaking ? "Stop speaking" : "Read answer aloud"}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition ${
                  isSpeaking
                    ? "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                    : "bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-950/60 dark:hover:text-brand-300"
                }`}
              >
                {isSpeaking ? (
                  <>
                    <Square className="w-2.5 h-2.5 fill-current" />
                    Stop
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3 h-3" />
                    Listen
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onCopy(message)}
                title="Copy response"
                aria-label="Copy response"
                className="p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition"
              >
                {isCopied ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
            </div>
          </div>
        )}
        <div>{message.content}</div>

        {/* Graphical Monthly Expense Comparison Card */}
        {comparison && (
          <AiComparisonCard
            data={comparison}
            currencySymbol={currencySymbol}
            currencyCode={currencyCode}
          />
        )}

        {/* Voice / Text Transaction Preview Confirmation Card */}
        {draft && (
          <div className="mt-3 rounded-2xl border border-brand-200/90 dark:border-brand-800 bg-brand-50/40 dark:bg-slate-900/80 p-3.5 space-y-2.5 whitespace-normal">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Transaction Preview
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  draft.transaction_type === "INCOME"
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                    : "bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300"
                }`}
              >
                {draft.transaction_type}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 p-2">
                <p className="text-[10px] text-slate-400 font-semibold">Amount</p>
                <p className="font-extrabold text-sm text-slate-900 dark:text-white tabular-nums">
                  {formatCurrency(draft.amount, currencySymbol, currencyCode)}
                </p>
              </div>
              <div className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 p-2">
                <p className="text-[10px] text-slate-400 font-semibold">Category</p>
                <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                  {draft.category_name}
                </p>
              </div>
              <div className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 p-2">
                <p className="text-[10px] text-slate-400 font-semibold">Title / Merchant</p>
                <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {draft.title}
                </p>
              </div>
              <div className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 p-2">
                <p className="text-[10px] text-slate-400 font-semibold">Date</p>
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {draft.transaction_date === getTodayIso() ? "Today" : draft.transaction_date}
                </p>
              </div>
            </div>

            {draftState === "saved" ? (
              <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Added to your Arthly ledger!
              </div>
            ) : draftState === "cancelled" ? (
              <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-500">
                <XCircle className="w-4 h-4 shrink-0" />
                Cancelled — not saved.
              </div>
            ) : (
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={isDraftConfirming}
                  onClick={() => onConfirmDraft(draft)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isDraftConfirming ? "Adding..." : "Confirm & Add"}
                </button>
                <button
                  type="button"
                  disabled={isDraftConfirming}
                  onClick={() => onCancelDraft(draft.idempotency_key)}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        <div
          className={`mt-2 text-[10px] ${
            isUser
              ? "text-blue-100/90 text-right"
              : "text-slate-400 dark:text-slate-500 flex items-center justify-between gap-3"
          }`}
        >
          <span>{formatActivityDate(message.created_at)}</span>
          {!isUser && message.language && (
            <span className="uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300">
              {message.language}
            </span>
          )}
        </div>
      </div>

      {isUser && (
        <div className="w-7 h-7 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center shrink-0 mb-1">
          <UserIcon className="w-3.5 h-3.5" />
        </div>
      )}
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
          ? "bg-brand-50 dark:bg-brand-950/60 border-brand-200 dark:border-brand-800 shadow-2xs"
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

  // Text-to-Speech (Web Speech API) state
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  // Voice transaction entry (inline Web Speech API) + draft confirmation state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const recognitionRef = useRef<any>(null);
  const [draftStatus, setDraftStatus] = useState<Record<string, "saved" | "cancelled">>({});
  const [confirmingDraftKey, setConfirmingDraftKey] = useState<string | null>(null);
  const draftLockRef = useRef<Set<string>>(new Set());

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const userQuestionCount = activeConv?.user_message_count ?? 0;
  const limitReached = Boolean(activeConv?.limit_reached || userQuestionCount >= MAX_QUESTIONS);

  // Load saved auto-speak preference from backend & localStorage
  useEffect(() => {
    if (typeof window !== "undefined") {
      setAutoSpeak(localStorage.getItem("arthly_tts_auto_speak") === "1");
    }
    api
      .getNotificationPreferences()
      .then((p) => {
        if (typeof p.tts_auto_speak === "boolean") {
          setAutoSpeak(p.tts_auto_speak);
          if (typeof window !== "undefined") {
            localStorage.setItem("arthly_tts_auto_speak", p.tts_auto_speak ? "1" : "0");
          }
        }
      })
      .catch(() => {});

    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const speakMessage = useCallback(
    (msg: AIMessage) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setError("Text-to-speech is not supported in this browser.");
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();

      const cleaned = cleanSpeechText(msg.content);
      if (!cleaned) return;

      const utter = new SpeechSynthesisUtterance(cleaned);
      const targetLocale = LANG_TTS_MAP[msg.language || "en"] || "en-IN";
      utter.lang = targetLocale;
      utter.rate = 0.98;

      const voices = synth.getVoices();
      if (voices.length > 0) {
        const exact = voices.find((v) => v.lang.toLowerCase() === targetLocale.toLowerCase());
        const prefix = voices.find((v) =>
          v.lang.toLowerCase().startsWith((msg.language || "en").toLowerCase())
        );
        if (exact) utter.voice = exact;
        else if (prefix) utter.voice = prefix;
      }

      utter.onstart = () => setSpeakingId(msg.id);
      utter.onend = () => setSpeakingId((cur) => (cur === msg.id ? null : cur));
      utter.onerror = () => setSpeakingId((cur) => (cur === msg.id ? null : cur));

      setSpeakingId(msg.id);
      synth.speak(utter);
    },
    []
  );

  const handleToggleSpeak = useCallback(
    (msg: AIMessage) => {
      if (speakingId === msg.id) {
        stopSpeech();
      } else {
        speakMessage(msg);
      }
    },
    [speakingId, speakMessage, stopSpeech]
  );

  const handleToggleAutoSpeak = useCallback(async () => {
    const next = !autoSpeak;
    setAutoSpeak(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("arthly_tts_auto_speak", next ? "1" : "0");
    }
    if (!next) stopSpeech();
    api.updateNotificationPreferences({ tts_auto_speak: next }).catch(() => {});
  }, [autoSpeak, stopSpeech]);

  const handleCopy = useCallback((msg: AIMessage) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(msg.content).catch(() => {});
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1500);
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await api.listAIConversations();
      setConversations(list);
    } catch {
      // non-fatal
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending, shotAnalysis]);

  const handleStartNewChat = useCallback(() => {
    stopSpeech();
    setActiveConv(null);
    setMessages([]);
    setSelectedLang("en");
    setInput("");
    setError("");
    setStatusNotice("");
    setShotAnalysis(null);
    setHistoryOpen(false);
    inputRef.current?.focus();
  }, [stopSpeech]);

  const handleOpenConversation = useCallback(
    async (id: string) => {
      stopSpeech();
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
    },
    [stopSpeech]
  );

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

      stopSpeech();
      sendingRef.current = true;
      setSending(true);
      setError("");
      setStatusNotice("");
      setInput("");

      try {
        let conv = activeConv;
        if (!conv) {
          conv = await api.createAIConversation({
            language: selectedLang === "auto" ? "en" : selectedLang,
          });
          setActiveConv(conv);
        }

        const res = await api.sendAIMessage(conv.id, {
          content: text,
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
        if (autoSpeak) {
          speakMessage(res.assistant_message);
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
    [activeConv, autoSpeak, input, limitReached, refreshHistory, selectedLang, speakMessage, stopSpeech]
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

  // --- Inline Voice Recording (Web Speech API, zero external paid services) ---
  const stopVoiceRecording = useCallback((cancel = false) => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      if (cancel) rec._arthlyCancelled = true;
      try {
        rec.stop();
      } catch {
        // ignore already stopped
      }
    }
    setIsRecordingVoice(false);
    if (cancel) setVoiceTranscript("");
  }, []);

  const handleToggleVoiceRecording = useCallback(() => {
    if (isRecordingVoice) {
      stopVoiceRecording(false);
      return;
    }
    if (limitReached) {
      setError(LIMIT_BANNER_TEXT);
      return;
    }
    if (typeof window === "undefined") return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError(
        "Voice recognition is not supported in this browser. Try Chrome or Edge, or type e.g. \"Add 30 rupees in food expense\"."
      );
      return;
    }

    stopSpeech();
    setError("");
    setVoiceTranscript("");

    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang =
      selectedLang === "gu" ? "gu-IN" : selectedLang === "hi" ? "hi-IN" : "en-IN";
    rec._arthlyCancelled = false;

    let latestFinal = "";
    rec.onresult = (event: any) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          latestFinal += `${chunk} `;
        } else {
          interim += chunk;
        }
      }
      setVoiceTranscript(`${latestFinal}${interim}`.trim());
    };
    rec.onerror = (ev: any) => {
      if (rec._arthlyCancelled) return;
      if (ev?.error === "not-allowed") {
        setError("Microphone permission was denied. Please allow mic access in browser settings.");
      } else if (ev?.error === "no-speech") {
        setError("No speech detected. Please speak clearly and try again.");
      } else {
        setError("Could not capture speech. Please try again.");
      }
      setIsRecordingVoice(false);
    };
    rec.onend = () => {
      const wasCancelled = Boolean(rec._arthlyCancelled);
      recognitionRef.current = null;
      setIsRecordingVoice(false);
      const finalText = latestFinal.trim();
      setVoiceTranscript("");
      if (!wasCancelled && finalText) {
        handleSend(finalText);
      }
    };

    try {
      recognitionRef.current = rec;
      setIsRecordingVoice(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setIsRecordingVoice(false);
      setError("Could not start microphone recording.");
    }
  }, [handleSend, isRecordingVoice, limitReached, selectedLang, stopSpeech, stopVoiceRecording]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current._arthlyCancelled = true;
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // --- Confirm & Add / Cancel Transaction Draft inside AI Chat ---
  const handleConfirmDraft = useCallback(
    async (draft: TransactionDraft) => {
      if (draftLockRef.current.has(draft.idempotency_key)) return;
      if (draftStatus[draft.idempotency_key]) return;
      draftLockRef.current.add(draft.idempotency_key);
      setConfirmingDraftKey(draft.idempotency_key);
      setError("");

      try {
        let catId = draft.category_id;
        if (!catId) {
          const cats = await api.listCategories(draft.transaction_type);
          const match =
            cats.find((c) => c.name.toLowerCase() === draft.category_name.toLowerCase()) ||
            cats.find((c) => c.name.toLowerCase().includes("other")) ||
            cats[0];
          if (!match) {
            throw new Error("No matching category found. Please create a category first.");
          }
          catId = match.id;
        }
        const saved = await api.createTransaction({
          transaction_type: draft.transaction_type,
          title: draft.title,
          amount: Number(draft.amount),
          category_id: catId,
          payment_mode: draft.transaction_type === "EXPENSE" ? draft.payment_mode || "Cash" : null,
          transaction_date: draft.transaction_date || getTodayIso(),
          notes: draft.notes || null,
        });
        setDraftStatus((prev) => ({ ...prev, [draft.idempotency_key]: "saved" }));
        setStatusNotice(
          `Added ${saved.transaction_type.toLowerCase()}: "${saved.title}" (${formatCurrency(
            saved.amount,
            currencySymbol,
            currencyCode
          )}) under ${saved.category_name}.`
        );
      } catch (err) {
        draftLockRef.current.delete(draft.idempotency_key);
        setError(err instanceof ApiError ? err.message : "Could not save transaction.");
      } finally {
        setConfirmingDraftKey(null);
      }
    },
    [currencyCode, currencySymbol, draftStatus]
  );

  const handleCancelDraft = useCallback((key: string) => {
    setDraftStatus((prev) => ({ ...prev, [key]: "cancelled" }));
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <AppShell>
      <div className="flex flex-col lg:flex-row gap-4 h-[calc(100vh-8.5rem)] min-h-[580px]">
        {/* Desktop Chat History Sidebar */}
        <aside className="hidden lg:flex flex-col w-72 shrink-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
            <button
              type="button"
              onClick={handleStartNewChat}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white text-xs font-semibold shadow-sm transition"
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
          {/* Premium Gradient Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-white via-brand-50/30 to-white dark:from-slate-900 dark:via-brand-950/20 dark:to-slate-900">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-sm">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {activeConv ? activeConv.title : "Arthly AI Assistant"}
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Private, SQL-backed insights · English, ગુજરાતી &amp; हिंदी
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleToggleAutoSpeak}
                title={autoSpeak ? "Auto-speak is ON" : "Auto-speak is OFF"}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                  autoSpeak
                    ? "bg-brand-50 dark:bg-brand-950/60 border-brand-200 dark:border-brand-800 text-brand-700 dark:text-brand-300"
                    : "bg-slate-100 dark:bg-slate-800 border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{autoSpeak ? "Voice On" : "Voice Off"}</span>
              </button>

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
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 bg-gradient-to-b from-[#F8FAFC] to-slate-50/80 dark:from-slate-950/70 dark:to-slate-900/70">
            {chatLoading ? (
              <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce" />
                <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.15s]" />
                <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.3s]" />
                <span>Loading conversation...</span>
              </div>
            ) : messages.length === 0 && !shotAnalysis ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-2xl mx-auto py-8">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-brand-600 to-indigo-600 flex items-center justify-center text-white mb-4 shadow-lg shadow-brand-600/20">
                  <Sparkles className="w-8 h-8" />
                </div>
                <span className="px-3 py-1 rounded-full bg-brand-50 dark:bg-brand-950/60 border border-brand-100 dark:border-brand-900 text-[11px] font-bold text-brand-700 dark:text-brand-300 mb-3">
                  100% Private · Zero External AI APIs
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  How can I help you today?
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-2 max-w-md">
                  Ask about monthly expenses, categories, merchant spending (Zepto, Uber, Rapido),
                  or tap Listen on any reply to hear it aloud.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-7">
                  {SUGGESTED_CARDS.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.text}
                        type="button"
                        disabled={sending}
                        onClick={() => handleSend(card.text)}
                        className="group flex items-start gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-brand-400 dark:hover:border-brand-600 hover:shadow-soft text-left transition-all disabled:opacity-50"
                      >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${card.accent}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-100 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition">
                            {card.text}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {card.sub}
                          </p>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-brand-600 shrink-0 mt-0.5 transition" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  isSpeaking={speakingId === msg.id}
                  onToggleSpeak={handleToggleSpeak}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                  currencySymbol={currencySymbol}
                  currencyCode={currencyCode}
                  draftStatus={draftStatus}
                  confirmingDraftKey={confirmingDraftKey}
                  onConfirmDraft={handleConfirmDraft}
                  onCancelDraft={handleCancelDraft}
                />
              ))
            )}

            {/* Inline typing indicator */}
            {(sending || scanningShot) && (
              <div className="arthly-msg-in flex items-end gap-2.5 justify-start">
                <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl rounded-bl-md px-4 py-3 text-xs text-slate-500 dark:text-slate-300 flex items-center gap-2 shadow-card">
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce" />
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.15s]" />
                  <span className="w-2 h-2 rounded-full bg-brand-600 animate-bounce [animation-delay:0.3s]" />
                  <span>
                    {scanningShot ? "Scanning screenshot..." : "Analyzing your Arthly records..."}
                  </span>
                </div>
              </div>
            )}

            {/* Inline Screenshot Confirmation Card */}
            {shotAnalysis && (
              <form
                onSubmit={handleConfirmShot}
                className="arthly-msg-in max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-brand-200 dark:border-brand-800 shadow-card p-4 space-y-3"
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
                  <div className="flex items-center gap-1.5 shrink-0">
                    {shotAnalysis.screenshot.payment_status &&
                      shotAnalysis.screenshot.payment_status !== "UNKNOWN" && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            shotAnalysis.screenshot.payment_status === "FAILED"
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : shotAnalysis.screenshot.payment_status === "PENDING"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              : shotAnalysis.screenshot.payment_status === "REFUNDED"
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          }`}
                        >
                          {shotAnalysis.screenshot.payment_status}
                        </span>
                      )}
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

          {/* Live Voice Recording Indicator */}
          {isRecordingVoice && (
            <div className="mx-4 mb-1 mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping shrink-0" />
                <span className="text-xs font-semibold text-rose-700 dark:text-rose-200 truncate">
                  {voiceTranscript || "Listening... speak e.g. \"Add 30 rupees in food expense\""}
                </span>
              </div>
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 text-rose-600 border border-rose-200 dark:border-rose-800 shrink-0"
              >
                Cancel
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
              <button
                type="button"
                disabled={limitReached || sending}
                onClick={handleToggleVoiceRecording}
                title={isRecordingVoice ? "Stop & send voice" : "Speak transaction or question"}
                aria-label={isRecordingVoice ? "Stop recording" : "Start voice entry"}
                className={`p-2.5 rounded-xl border shrink-0 transition disabled:opacity-50 ${
                  isRecordingVoice
                    ? "bg-rose-600 border-rose-600 text-white animate-pulse"
                    : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-brand-600"
                }`}
              >
                {isRecordingVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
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
                className="p-2.5 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white disabled:opacity-50 shrink-0 transition shadow-sm"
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
