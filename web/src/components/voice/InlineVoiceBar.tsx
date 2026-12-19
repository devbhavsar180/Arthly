"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mic, MicOff, Sparkles, RefreshCw, AlertCircle, ArrowUpRight } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { CandidateTransaction, TransactionType } from "@/types";

const LANG_OPTIONS = [
  { code: "en", label: "EN", speechLang: "en-IN" },
  { code: "gu", label: "ગુજ", speechLang: "gu-IN" },
  { code: "hi", label: "हिंदी", speechLang: "hi-IN" },
  { code: "auto", label: "Auto", speechLang: "en-IN" },
] as const;

export function InlineVoiceBar({
  expectedType,
  onParsed,
}: {
  expectedType: TransactionType;
  onParsed: (candidate: CandidateTransaction, autoSave: boolean) => void;
}) {
  const [lang, setLang] = useState<"en" | "gu" | "hi" | "auto">("en");
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [autoSave, setAutoSave] = useState(false);
  const [err, setErr] = useState("");
  const [supported, setSupported] = useState(true);
  const recRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SR) setSupported(false);
      setAutoSave(localStorage.getItem("arthly_voice_direct_save") === "1");
    }
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const parseSentence = async (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setParsing(true);
    setErr("");
    try {
      const res = await api.parseVoiceText({ text: clean, language: lang });
      const first = res.transactions?.[0];
      if (!first) {
        setErr("Could not extract transaction details. Please speak or type more clearly.");
        return;
      }
      onParsed(first, autoSave);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Voice parsing failed.");
    } finally {
      setParsing(false);
    }
  };

  const toggleMic = () => {
    setErr("");
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setErr("Browser mic recognition unavailable. Type your sentence and tap Fill.");
      return;
    }
    try {
      const rec = new SR();
      const cfg = LANG_OPTIONS.find((l) => l.code === lang);
      rec.lang = cfg?.speechLang || "en-IN";
      rec.continuous = false;
      rec.interimResults = true;
      let latest = "";
      rec.onstart = () => setListening(true);
      rec.onresult = (event: any) => {
        let out = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          out += event.results[i][0].transcript;
        }
        latest = out;
        setText(out);
      };
      rec.onerror = (ev: any) => {
        setListening(false);
        if (ev.error === "not-allowed") {
          setErr("Microphone permission denied. Allow mic access in your browser.");
        }
      };
      rec.onend = () => {
        setListening(false);
        if (latest.trim()) {
          parseSentence(latest);
        }
      };
      recRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setErr("Could not start microphone.");
    }
  };

  const toggleAutoSave = (checked: boolean) => {
    setAutoSave(checked);
    if (typeof window !== "undefined") {
      localStorage.setItem("arthly_voice_direct_save", checked ? "1" : "0");
    }
  };

  return (
    <div className="mb-5 p-4 rounded-2xl bg-gradient-to-r from-brand-50/70 via-indigo-50/50 to-white dark:from-brand-950/40 dark:via-indigo-950/30 dark:to-slate-900 border border-brand-200/70 dark:border-brand-800/60 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-brand-600 text-white flex items-center justify-center">
            <Mic className="w-3.5 h-3.5" />
          </span>
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Voice {expectedType === "INCOME" ? "Income" : "Expense"} Entry
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Speak naturally in English, ગુજરાતી, or हिंदी
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex p-0.5 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
            {LANG_OPTIONS.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => setLang(l.code)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition ${
                  lang === l.code
                    ? "bg-brand-600 text-white"
                    : "text-slate-500 dark:text-slate-300 hover:text-slate-900"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <Link
            href="/voice-entry"
            className="text-[10px] font-semibold text-brand-600 dark:text-brand-400 inline-flex items-center gap-0.5 hover:underline"
          >
            Multi-item
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={toggleMic}
          disabled={!supported}
          title={listening ? "Stop listening" : "Tap to speak"}
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition ${
            listening
              ? "bg-rose-500 text-white animate-pulse shadow-sm"
              : "bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-50"
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              parseSentence(text);
            }
          }}
          placeholder={
            expectedType === "INCOME"
              ? 'e.g. "I received 5000 rupees salary"'
              : 'e.g. "Add 500 rupees Zepto expense" or "મેં આજે 250 રૂપિયા શાકભાજી માટે ખર્ચ્યા"'
          }
          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />

        <button
          type="button"
          disabled={parsing || !text.trim()}
          onClick={() => parseSentence(text)}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 dark:bg-brand-600 hover:bg-slate-800 dark:hover:bg-brand-700 text-white text-xs font-semibold disabled:opacity-50 shrink-0"
        >
          {parsing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          Fill
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoSave}
            onChange={(e) => toggleAutoSave(e.target.checked)}
            className="w-3.5 h-3.5 accent-brand-600 rounded"
          />
          Direct save when amount &amp; category are clearly detected
        </label>
        {listening && <span className="font-bold text-rose-600">Listening...</span>}
      </div>

      {err && (
        <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
    </div>
  );
}
