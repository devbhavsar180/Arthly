"use client";

import React, { useState } from "react";
import { Check, X, Info, Eye, EyeOff } from "lucide-react";

export interface PasswordRules {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

export function evaluatePassword(password: string): PasswordRules {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[@#$%^&*!_~`+=()[\]{}|\\:;"'<>,.?/-]/.test(password);
  const isValid = minLength && hasUpper && hasLower && hasNumber && hasSpecial;
  return { minLength, hasUpper, hasLower, hasNumber, hasSpecial, isValid };
}

interface PasswordInputWithRulesProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  showChecklistAlways?: boolean;
}

export function PasswordInputWithRules({
  id = "password",
  label = "Password",
  value,
  onChange,
  placeholder = "••••••••",
  disabled = false,
  required = true,
  showChecklistAlways = false,
}: PasswordInputWithRulesProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [showTooltip, setShowTooltip] = useState(false);
  const rules = evaluatePassword(value);

  const checklistItems = [
    { label: "Minimum 8 characters", met: rules.minLength },
    { label: "At least one uppercase letter (A-Z)", met: rules.hasUpper },
    { label: "At least one lowercase letter (a-z)", met: rules.hasLower },
    { label: "At least one number (0-9)", met: rules.hasNumber },
    { label: "At least one special character (@, #, $, %, &, etc.)", met: rules.hasSpecial },
  ];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
          {label}
          {required && <span className="text-rose-500">*</span>}
        </label>
        <div className="relative flex items-center">
          <button
            type="button"
            onClick={() => setShowTooltip((prev) => !prev)}
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
            aria-label="Password requirements"
            className="p-1 text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 transition"
          >
            <Info className="w-4 h-4" />
          </button>
          {showTooltip && (
            <div className="absolute right-0 bottom-full mb-2 w-64 p-3 bg-slate-900/95 text-white text-xs rounded-xl shadow-xl z-50 backdrop-blur-sm border border-slate-700/80">
              <p className="font-semibold text-slate-200 mb-2 border-b border-slate-800 pb-1">
                Password Requirements
              </p>
              <ul className="space-y-1.5 text-[11px]">
                {checklistItems.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-1.5">
                    {item.met ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <X className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                    <span className={item.met ? "text-emerald-300 font-medium" : "text-slate-300"}>
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        <input
          id={id}
          type={showPassword ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600 transition"
        />
        <button
          type="button"
          onClick={() => setShowPassword((p) => !p)}
          tabIndex={-1}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
          aria-label={showPassword ? "Hide password" : "Show password"}
        >
          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>

      {/* Dynamic checklist display (active while typing or if showChecklistAlways) */}
      {(value.length > 0 || showChecklistAlways) && (
        <div className="mt-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-850/80 border border-slate-200/80 dark:border-slate-800 text-xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Security Checklist
            </span>
            <span className={`text-[11px] font-semibold ${rules.isValid ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
              {rules.isValid ? "✓ Strong Password" : "Incomplete"}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px]">
            {checklistItems.map((item, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <span
                  className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 text-[10px] ${
                    item.met
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"
                      : "bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
                  }`}
                >
                  {item.met ? "✓" : "•"}
                </span>
                <span className={item.met ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-slate-500 dark:text-slate-400"}>
                  {item.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
