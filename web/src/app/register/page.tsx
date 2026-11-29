"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  User,
  Mail,
  Lock,
  ArrowRight,
  Smartphone,
  KeyRound,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  Eye,
  EyeOff,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { api, ApiError } from "@/lib/api";
import { ThemedLogo } from "@/components/common/ThemedLogo";
import {
  PasswordInputWithRules,
  evaluatePassword,
} from "@/components/auth/PasswordStrengthChecklist";

export default function RegisterPage() {
  const { registerWithOtp } = useAuth();

  // Mobile & OTP State
  const [mobileDigits, setMobileDigits] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [isMobileVerified, setIsMobileVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);

  // User Profile State
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Status & Feedback
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const cleanMobile = mobileDigits.replace(/\D/g, "");
  const formattedMobile = `+91${cleanMobile}`;

  // 1. Send OTP Request
  const handleSendOtp = async () => {
    setError("");
    setInfoMsg("");

    if (cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit Indian mobile number.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.sendOtp({
        mobile_number: formattedMobile,
        purpose: "REGISTER",
      });
      setOtpSent(true);
      setInfoMsg(res.message);
      setDevOtpHint(res.dev_otp || null);
      setCooldown(res.cooldown_seconds || 60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send verification OTP.");
    } finally {
      setSubmitting(false);
    }
  };

  // 2. Verify OTP directly
  const handleVerifyOtp = async () => {
    setError("");
    setInfoMsg("");

    if (otp.trim().length !== 6) {
      setError("Please enter the 6-digit OTP code.");
      return;
    }

    setVerifyingOtp(true);
    try {
      const res = await api.verifyOtp({
        mobile_number: formattedMobile,
        otp: otp.trim(),
        purpose: "REGISTER",
      });
      setIsMobileVerified(true);
      setVerificationToken(res.verification_token || null);
      setInfoMsg("Mobile number verified successfully! Please complete your account details.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid or expired OTP code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  // 3. Final Registration Submit
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!isMobileVerified) {
      setError("Please verify your mobile number with OTP first.");
      return;
    }

    if (fullName.trim().length < 2) {
      setError("Please enter your full name (minimum 2 characters).");
      return;
    }

    const passwordRules = evaluatePassword(password);
    if (!passwordRules.isValid) {
      setError("Password does not satisfy all security requirements.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await registerWithOtp({
        full_name: fullName.trim(),
        mobile_number: formattedMobile,
        email: email.trim() || undefined,
        password,
        verification_token: verificationToken || undefined,
        otp: otp.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const passwordRules = evaluatePassword(password);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 transition-colors">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-soft p-7 sm:p-8">
        {/* Header with Themed Logo */}
        <div className="flex items-center gap-3.5 mb-6">
          <ThemedLogo
            width={48}
            height={48}
            className="w-12 h-12 rounded-2xl object-contain shadow-xs shrink-0"
            priority
          />
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              Create Arthly Account
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Personal finance & expense management
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs font-medium text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {infoMsg && (
          <div className="mb-4 p-3 rounded-xl bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-900/50 text-xs font-medium text-brand-800 dark:text-brand-300">
            <p>{infoMsg}</p>
            {devOtpHint && (
              <p className="mt-1 font-mono font-bold text-brand-700 dark:text-brand-400">
                Development Sandbox OTP: {devOtpHint}
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          {/* Step 1: Mobile Number with +91 Country Code */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Mobile Number (India) <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1 flex">
                <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                  🇮🇳 +91
                </span>
                <div className="relative flex-1">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    disabled={isMobileVerified || submitting}
                    value={mobileDigits}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 10);
                      setMobileDigits(v);
                    }}
                    placeholder="98765 43210"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-r-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800 disabled:opacity-75 disabled:bg-slate-100 dark:disabled:bg-slate-800/90"
                  />
                </div>
              </div>

              {!isMobileVerified ? (
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={submitting || cleanMobile.length !== 10 || cooldown > 0}
                  className="px-3.5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold whitespace-nowrap shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting && !otpSent ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : cooldown > 0 ? (
                    `${cooldown}s`
                  ) : otpSent ? (
                    "Resend"
                  ) : (
                    "Send OTP"
                  )}
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Verified</span>
                </div>
              )}
            </div>
          </div>

          {/* Inline OTP Section directly below mobile number */}
          {otpSent && !isMobileVerified && (
            <div className="p-3.5 rounded-2xl bg-brand-50/50 dark:bg-slate-800/80 border border-brand-100 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Enter 6-Digit OTP Code <span className="text-rose-500">*</span>
                </label>
                {cooldown > 0 && (
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Resend in {cooldown}s
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="••••••"
                    className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm tracking-[0.3em] font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleVerifyOtp}
                  disabled={verifyingOtp || otp.length !== 6}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                >
                  {verifyingOtp ? "Verifying..." : "Verify OTP"}
                </button>
              </div>
            </div>
          )}

          {/* Account Details Form (Visible after OTP verification) */}
          {isMobileVerified && (
            <div className="space-y-3.5 pt-2 border-t border-slate-100 dark:border-slate-800 animate-in fade-in duration-300">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your legal or preferred name"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email Address <span className="text-slate-400 font-normal">(Optional for backup)</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              {/* Strong Password Input with 5 Requirements & (i) Checklist */}
              <PasswordInputWithRules
                id="register-password"
                label="Create Password"
                value={password}
                onChange={setPassword}
                required
                showChecklistAlways={password.length > 0}
              />

              {/* Confirm Password Field */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Confirm Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className={`w-full pl-10 pr-10 py-2.5 rounded-xl border ${
                      confirmPassword && confirmPassword !== password
                        ? "border-rose-300 dark:border-rose-700 focus:border-rose-500"
                        : "border-slate-200 dark:border-slate-700 focus:border-brand-500"
                    } bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:bg-white dark:focus:bg-slate-800`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {confirmPassword && confirmPassword !== password && (
                  <p className="mt-1 text-[11px] text-rose-500">Passwords do not match</p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || !passwordRules.isValid || password !== confirmPassword}
                className="w-full mt-3 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? "Creating Account..." : "Complete Registration"}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-center space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-brand-600 dark:text-brand-400 hover:underline"
            >
              Sign in
            </Link>
          </p>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-sage-600 dark:text-emerald-400" />
            <span>Encrypted passwords • Strict financial privacy</span>
          </div>
        </div>
      </div>
    </div>
  );
}
