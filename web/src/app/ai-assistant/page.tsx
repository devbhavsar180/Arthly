"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Brain,
  Download,
  ExternalLink,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { WebAiChartCard } from "@/components/ai/WebAiChartCard";
import { WebAiConfirmationCard } from "@/components/ai/WebAiConfirmationCard";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency } from "@/lib/format";
import {
  AiChartPayload,
  AiClientAction,
  AiInsightsResponse,
  AiMemoryItem,
  AiSummaryCard,
  AiTablePayload,
  AiTransactionDraft,
  Category,
} from "@/types";

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  language: string;
  spoken_reply?: string;
  cards?: AiSummaryCard[];
  charts?: AiChartPayload[];
  table?: AiTablePayload | null;
  action_draft?: AiTransactionDraft | null;
  client_action?: AiClientAction | null;
  suggestions?: string[];
  warnings?: string[];
  feedback?: "UP" | "DOWN" | null;
  failedText?: string;
}

const STARTER_PROMPTS = [
  "How much did I spend this month?",
  "Where am I spending the most money?",
  "Compare last month and this month",
  "How much money did I save this month?",
  "Predict my spending this month",
  "Can I reduce my monthly expenses?",
  "Aaje 200 rupiya food ma kharchya",
  "Help me save 1 lakh in 12 months",
];

export default function AiAssistantPage() {
  const router = useRouter();
  const { currencySymbol, currencyCode } = useAuth();
  const fmt = (v: number) => formatCurrency(v, currencySymbol, currencyCode);

  const [tab, setTab] = useState<"chat" | "insights" | "memory">("chat");
  const [language, setLanguage] = useState<"auto" | "en" | "gu" | "hi">("auto");
  const [autoSpeak, setAutoSpeak] = useState(false);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [speechNotice, setSpeechNotice] = useState("");

  const [insights, setInsights] = useState<AiInsightsResponse | null>(null);
  const [memories, setMemories] = useState<AiMemoryItem[]>([]);
  const [newKey, setNewKey] = useState("");
  const [newVal, setNewVal] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  const speak = useCallback((text: string, lang: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.slice(0, 400));
      utter.lang = lang === "gu" ? "gu-IN" : lang === "hi" ? "hi-IN" : "en-IN";
      window.speechSynthesis.speak(utter);
    } catch {}
  }, []);

  const loadInit = useCallback(async () => {
    try {
      const [hist, cats] = await Promise.all([
        api.aiHistory({ limit: 50 }),
        api.listCategories().catch(() => [] as Category[]),
      ]);
      setCategories(cats);
      if (hist.conversation_id) setConversationId(hist.conversation_id);
      if (hist.messages.length > 0) {
        setMessages(
          hist.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            language: m.language,
            spoken_reply: m.structured_payload?.spoken_reply,
            cards: m.structured_payload?.cards || [],
            charts: m.structured_payload?.charts || [],
            table: m.structured_payload?.table || null,
            action_draft: m.structured_payload?.action_draft || null,
            client_action: m.structured_payload?.client_action || null,
            suggestions: m.structured_payload?.suggestions || [],
            warnings: m.structured_payload?.warnings || [],
            feedback: m.feedback || null,
          }))
        );
      }
    } catch {}
  }, []);

  const loadInsights = useCallback(async () => {
    try {
      setInsights(await api.aiInsights());
    } catch {}
  }, []);

  const loadMemories = useCallback(async () => {
    try {
      setMemories(await api.aiListMemory());
    } catch {}
  }, []);

  useEffect(() => {
    loadInit();
  }, [loadInit]);

  useEffect(() => {
    if (tab === "insights") loadInsights();
    if (tab === "memory") loadMemories();
  }, [tab, loadInsights, loadMemories]);

  const executeClientAction = useCallback(
    async (action: AiClientAction) => {
      try {
        if (action.action_type === "DOWNLOAD_REPORT" && action.download_endpoint) {
          await api.downloadReportPath(
            action.download_endpoint,
            action.filename || `arthly_report_${Date.now()}.pdf`
          );
        } else if (action.action_type === "NAVIGATE" && action.web_route) {
          setTimeout(() => router.push(action.web_route!), 450);
        }
      } catch (err) {
        setSpeechNotice(err instanceof ApiError ? err.message : "Could not complete requested action.");
      }
    },
    [router]
  );

  const sendMessage = async (override?: string, source: "text" | "voice" = "text") => {
    const clean = (override ?? inputText).trim();
    if (!clean || sending) return;
    if (!override) setInputText("");

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: clean, language },
    ]);
    setSending(true);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 80);

    try {
      const res =
        source === "voice"
          ? await api.aiVoiceParse({
              message: clean,
              conversation_id: conversationId,
              language,
              auto_execute: true,
            })
          : await api.aiChat({
              message: clean,
              conversation_id: conversationId,
              language,
              auto_execute: false,
            });
      setConversationId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        {
          id: res.message_id,
          role: "assistant",
          content: res.reply,
          language: res.language,
          spoken_reply: res.spoken_reply,
          cards: res.cards,
          charts: res.charts,
          table: res.table,
          action_draft: res.action_draft,
          client_action: res.client_action,
          suggestions: res.suggestions,
          warnings: res.warnings,
          feedback: null,
        },
      ]);
      if (autoSpeak && res.spoken_reply) {
        speak(res.spoken_reply, res.language);
      }
      if (res.client_action) {
        await executeClientAction(res.client_action);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: err instanceof ApiError ? err.message : "Could not reach Arthly AI.",
          language: "en",
          failedText: clean,
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 120);
    }
  };

  const toggleVoice = () => {
    setSpeechNotice("");
    if (recording && recognitionRef.current) {
      recognitionRef.current.stop();
      setRecording(false);
      return;
    }

    const SpeechRecognitionCtor =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (!SpeechRecognitionCtor) {
      setSpeechNotice(
        "Browser speech recognition is unavailable here. Please type your Gujarati, Hindi, or English command directly."
      );
      return;
    }

    const rec = new SpeechRecognitionCtor();
    rec.lang = language === "gu" ? "gu-IN" : language === "hi" ? "hi-IN" : "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
      setRecording(false);
      if (transcript) {
        sendMessage(transcript, "voice");
      }
    };
    rec.onerror = () => {
      setRecording(false);
      setSpeechNotice("Voice capture did not complete. You can type your message below.");
    };
    rec.onend = () => setRecording(false);
    recognitionRef.current = rec;
    setRecording(true);
    rec.start();
  };

  const handleFeedback = async (msgId: string, fb: "UP" | "DOWN") => {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, feedback: fb } : m)));
    try {
      await api.aiFeedback(msgId, fb);
    } catch {}
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newVal.trim()) return;
    await api.aiUpsertMemory({ memory_key: newKey.trim(), memory_value: newVal.trim() });
    setNewKey("");
    setNewVal("");
    loadMemories();
  };

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Top Bar */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                Arthly AI Finance Assistant
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                100% private internal NLP, ML forecasting & analytics using your real Arthly data
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["chat", "insights", "memory"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                  tab === t
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {t === "chat" ? "AI Chat" : t === "insights" ? "Smart Insights" : "AI Memory"}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAutoSpeak((s) => !s)}
              className={`p-2 rounded-xl border text-xs ${
                autoSpeak
                  ? "bg-brand-600 border-brand-600 text-white"
                  : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
              title="Toggle voice replies"
            >
              {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={async () => {
                await api.aiClearHistory();
                setMessages([]);
                setConversationId(null);
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-rose-500"
              title="Clear history"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {tab === "chat" && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col h-[70vh]">
            {/* Language Pills */}
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-400">Language:</span>
              {[
                { code: "auto", label: "Auto Detect" },
                { code: "gu", label: "ગુજરાતી (Gujarati)" },
                { code: "hi", label: "हिंदी (Hindi)" },
                { code: "en", label: "English" },
              ].map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setLanguage(l.code as any)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    language === l.code
                      ? "bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800"
                      : "text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.length === 0 ? (
                <div className="max-w-xl mx-auto text-center py-8 space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Ask anything about your finances
                  </h2>
                  <div className="flex flex-wrap justify-center gap-2">
                    {STARTER_PROMPTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => sendMessage(p)}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-brand-50 dark:hover:bg-brand-950/40 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-2xl rounded-2xl px-4 py-3 ${
                        m.role === "user"
                          ? "bg-brand-600 text-white rounded-br-sm"
                          : "bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-bl-sm w-full"
                      }`}
                    >
                      <p className="text-sm whitespace-pre-wrap">{m.content}</p>

                      {m.cards && m.cards.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                          {m.cards.map((c, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            >
                              <p className="text-[10px] font-bold uppercase text-slate-400">
                                {c.label}
                              </p>
                              <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                                {c.value}
                              </p>
                              {c.subtext && (
                                <p className="text-[10px] text-slate-500">{c.subtext}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {m.charts &&
                        m.charts.map((ch, idx) => (
                          <WebAiChartCard key={idx} chart={ch} currencySymbol={currencySymbol} />
                        ))}

                      {m.table && m.table.rows.length > 0 && (
                        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              <tr>
                                {m.table.headers.map((h, i) => (
                                  <th key={i} className="px-3 py-2 font-bold">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {m.table.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="px-3 py-2">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {m.action_draft && (
                        <WebAiConfirmationCard
                          draft={m.action_draft}
                          categories={categories}
                          currencySymbol={currencySymbol}
                          onConfirmed={(msg) =>
                            setMessages((prev) => [
                              ...prev,
                              {
                                id: `conf-${Date.now()}`,
                                role: "assistant",
                                content: msg,
                                language: m.language,
                              },
                            ])
                          }
                        />
                      )}

                      {m.client_action && (
                        <button
                          type="button"
                          onClick={() => executeClientAction(m.client_action!)}
                          className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-xs transition"
                        >
                          {m.client_action.action_type === "DOWNLOAD_REPORT" ? (
                            <Download className="w-3.5 h-3.5" />
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5" />
                          )}
                          {m.client_action.label}
                        </button>
                      )}

                      {m.failedText && (
                        <button
                          type="button"
                          onClick={() => sendMessage(m.failedText)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-brand-600"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Retry
                        </button>
                      )}

                      {m.role === "assistant" && !m.failedText && (
                        <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => speak(m.spoken_reply || m.content, m.language)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-brand-600"
                          >
                            <Volume2 className="w-3.5 h-3.5" /> Listen
                          </button>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleFeedback(m.id, "UP")}
                              className={m.feedback === "UP" ? "text-emerald-600" : "text-slate-400"}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(m.id, "DOWN")}
                              className={m.feedback === "DOWN" ? "text-rose-500" : "text-slate-400"}
                            >
                              <ThumbsDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {m.suggestions && m.suggestions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {m.suggestions.map((sug, si) => (
                            <button
                              key={si}
                              type="button"
                              onClick={() => sendMessage(sug)}
                              className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:bg-brand-50"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {sending && (
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-500">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse text-brand-600" />
                  Arthly AI is analyzing your data...
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {speechNotice && (
              <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs">
                {speechNotice}
              </div>
            )}

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
            >
              <button
                type="button"
                onClick={toggleVoice}
                className={`p-2.5 rounded-xl transition ${
                  recording
                    ? "bg-rose-500 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-brand-600 dark:text-brand-400"
                }`}
                title="Voice Input"
              >
                {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Ask about spending, compare months, or type e.g. 'Aaje 200 rupiya food ma kharchya'"
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || sending}
                className="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </div>
        )}

        {tab === "insights" && insights && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-400">Spent This Month</p>
                <p className="text-lg font-extrabold text-rose-500">
                  {fmt(insights.current_month_spend)}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-400">Est. End-of-Month</p>
                <p className="text-lg font-extrabold text-amber-500">
                  {insights.predicted_month_spend != null
                    ? fmt(insights.predicted_month_spend)
                    : "Need data"}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-400">Net Month Savings</p>
                <p className="text-lg font-extrabold text-emerald-500">
                  {fmt(insights.current_month_savings)}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-400">Learned Rules</p>
                <p className="text-lg font-extrabold text-brand-600">
                  {insights.learned_categories_count}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {insights.insights.map((ins) => (
                <div
                  key={ins.id}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-brand-600 inline-flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5" /> {ins.category}
                    </span>
                    {ins.is_estimate && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                        ESTIMATE
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{ins.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{ins.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "memory" && (
          <div className="space-y-4">
            <form
              onSubmit={handleAddMemory}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Key (e.g. preferred_language)"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
              <input
                type="text"
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                placeholder="Value (e.g. gu)"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold"
              >
                Save Memory
              </button>
            </form>

            <div className="space-y-2">
              {memories.map((mem) => (
                <div
                  key={mem.id}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-[11px] font-bold text-brand-600 inline-flex items-center gap-1">
                      <Brain className="w-3.5 h-3.5" /> {mem.category} · {mem.source}
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {mem.memory_key}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{mem.memory_value}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.aiDeleteMemory(mem.id);
                      setMemories((prev) => prev.filter((x) => x.id !== mem.id));
                    }}
                    className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
