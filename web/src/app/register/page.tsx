"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  User,
  Mail,
  ArrowRight,
  Smartphone,
  KeyRound,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  Copy,
  Check,
  Info,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { ThemedLogo } from "@/components/common/ThemedLogo";
import {
  PasswordInputWithRules,
  evaluatePassword,
} from "@/components/auth/PasswordStrengthChecklist";

export default function RegisterPage() {
  const router = useRouter();

  // 1. Full Name
  const [fullName, setFullName] = useState("");

  // 2. Mobile Number & 3. Local/Demo OTP Verification
  const [mobileDigits, setMobileDigits] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const [isMobileVerified, setIsMobileVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verifySuccessMsg, setVerifySuccessMsg] = useState("");

  // 4. Email Address
  const [email, setEmail] = useState("");

  // 5. Password
  const [password, setPassword] = useState("");

  // Status & Feedback
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [registrationSuccess, setRegistrationSuccess] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (expiresIn <= 0) return;
    const t = setTimeout(() => setExpiresIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [expiresIn]);

  const cleanMobile = mobileDigits.replace(/\D/g, "");
  const formattedMobile = `+91${cleanMobile}`;

  // Automatically reset OTP verification whenever mobile number changes
  const handleMobileChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 10);
    if (digits !== mobileDigits) {
      setMobileDigits(digits);
      setIsMobileVerified(false);
      setVerificationToken(null);
      setVerifySuccessMsg("");
      setOtpSent(false);
      setDemoOtp(null);
      setOtp("");
      setCooldown(0);
      setExpiresIn(0);
      setError("");
    }
  };

  // Get OTP / Resend OTP (Local/Demo 4-digit OTP)
  const handleGetOtp = async () => {
    setError("");
    setVerifySuccessMsg("");

    if (cleanMobile.length !== 10) {
      setError("Please enter a valid 10-digit Indian mobile number.");
      return;
    }

    setSendingOtp(true);
    try {
      const res = await api.sendOtp({
        mobile_number: formattedMobile,
        purpose: "REGISTER",
      });
      setOtpSent(true);
      setOtp("");
      setIsMobileVerified(false);
      setVerificationToken(null);
      setDemoOtp(res.demo_otp || res.dev_otp || null);
      setCooldown(res.cooldown_seconds || 15);
      setExpiresIn(res.expires_in_seconds || 300);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not generate Local/Demo OTP.");
    } finally {
      setSendingOtp(false);
    }
  };

  // Verify 4-digit OTP on backend
  const handleVerifyOtp = async () => {
    setError("");
    setVerifySuccessMsg("");

    if (otp.trim().length !== 4) {
      setError("Please enter the 4-digit OTP code.");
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
      setVerifySuccessMsg("Mobile Number Verified Successfully!");
    } catch (err) {
      setIsMobileVerified(false);
      setVerificationToken(null);
      setError(err instanceof ApiError ? err.message : "Invalid or expired OTP code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  // Complete Registration -> Show success message & Redirect to Login Screen
  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (fullName.trim().length < 2) {
      setError("Please enter your full name (minimum 2 characters).");
      return;
    }
    if (!isMobileVerified || !verificationToken) {
      setError("Please verify your mobile number using OTP before creating an account.");
      return;
    }
    const emailTrimmed = email.trim();
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setError("Please enter a valid email address.");
      return;
    }
    const rules = evaluatePassword(password);
    if (!rules.isValid) {
      setError("Please satisfy all 5 password security requirements.");
      return;
    }

    setSubmitting(true);
    try {
      await api.registerWithOtp({
        full_name: fullName.trim(),
        mobile_number: formattedMobile,
        email: emailTrimmed,
        password,
        verification_token: verificationToken,
      });

      setRegistrationSuccess("Congratulations! Your account has been registered successfully.");
      setTimeout(() => {
        router.push("/login?registered=1");
      }, 1500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const passwordRules = evaluatePassword(password);
  const canCreateAccount =
    !submitting &&
    !registrationSuccess &&
    fullName.trim().length >= 2 &&
    isMobileVerified &&
    Boolean(verificationToken) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    passwordRules.isValid;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#081210] flex items-center justify-center p-4 transition-colors">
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
              Personal finance, budgets & smart expense tracking
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {registrationSuccess && (
          <div className="mb-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{registrationSuccess}</span>
          </div>
        )}

        <form onSubmit={handleCreateAccount} className="space-y-4">
          {/* 1. Full Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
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
                placeholder="Enter Full Name"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800 transition"
              />
            </div>
          </div>

          {/* 2. Mobile Number */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Mobile Number <span className="text-rose-500">*</span>
            </label>
            <div className="relative flex">
              <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                +91
              </span>
              <div className="relative flex-1">
                <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={mobileDigits}
                  onChange={(e) => handleMobileChange(e.target.value)}
                  placeholder="Enter Mobile Number"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-r-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800 transition"
                />
              </div>
            </div>

            {/* Get OTP / Resend OTP Button directly below Mobile Number */}
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleGetOtp}
                disabled={sendingOtp || cleanMobile.length !== 10 || cooldown > 0}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                {sendingOtp ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                {cooldown > 0
                  ? `Resend OTP (${cooldown}s)`
                  : otpSent
                  ? "Resend OTP"
                  : "Get OTP"}
              </button>

              {otpSent && expiresIn > 0 && !isMobileVerified && (
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Expires in {formatTimer(expiresIn)}
                </span>
              )}
            </div>
          </div>

          {/* 3. OTP Verification Section (EXACTLY BELOW Mobile Number) */}
          {(otpSent || isMobileVerified) && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  OTP Verification
                </label>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 text-[10px] font-bold">
                  <Info className="w-3 h-3" /> Local / Demo OTP
                </span>
              </div>

              {/* Generated 4-Digit Local/Demo OTP Display */}
              {demoOtp && !isMobileVerified && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-brand-50 dark:bg-brand-950/50 border border-brand-200 dark:border-brand-800/80">
                  <div className="text-xs text-brand-800 dark:text-brand-200">
                    <span className="text-[11px] block text-brand-700 dark:text-brand-300">
                      Local/Demo OTP (no SMS sent):
                    </span>
                    <span className="font-mono font-extrabold text-base tracking-[0.25em] text-brand-700 dark:text-brand-300">
                      {demoOtp}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(demoOtp);
                      setOtp(demoOtp);
                      setCopiedOtp(true);
                      setTimeout(() => setCopiedOtp(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-brand-200 dark:border-brand-700 text-[11px] font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-100/50 dark:hover:bg-slate-800 transition"
                  >
                    {copiedOtp ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedOtp ? "Filled" : "Copy & Fill"}
                  </button>
                </div>
              )}

              {/* OTP Input + Verify Button */}
              {!isMobileVerified ? (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="Enter 4-Digit OTP"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm tracking-[0.25em] font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 placeholder:tracking-normal placeholder:font-sans placeholder:font-normal placeholder:text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyOtp}
                    disabled={verifyingOtp || otp.length !== 4}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                  >
                    {verifyingOtp ? "Verifying..." : "Verify"}
                  </button>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{verifySuccessMsg || "Mobile Number Verified Successfully!"}</span>
                </div>
              )}
            </div>
          )}

          {/* 4. Email Address */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Email Address <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter Email Address"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800 transition"
              />
            </div>
          </div>

          {/* 5. Password (with (i) info button, dynamic checklist & show/hide toggle) */}
          <PasswordInputWithRules
            id="register-password"
            label="Password"
            value={password}
            onChange={setPassword}
            placeholder="Enter Password"
            required
            showChecklistAlways={password.length > 0}
          />

          <button
            type="submit"
            disabled={!canCreateAccount}
            className="w-full mt-2 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? "Creating Account..." : "Create Account"}
            <ArrowRight className="w-4 h-4" />
          </button>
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
            <span>Encrypted passwords • Local/Demo OTP verification</span>
          </div>
        </div>
      </div>
    </div>
  );
}
