"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  api,
  ApiError,
  clearTokens,
  getCachedUser,
  getStoredAccessToken,
  getStoredRefreshToken,
  storeCachedUser,
  storeTokens,
} from "@/lib/api";
import { User } from "@/types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  currencySymbol: string;
  currencyCode: string;
  login: (identifier: string, password: string) => Promise<void>;
  loginWithOtp: (mobileNumber: string, otpOrToken: { otp?: string; verification_token?: string }) => Promise<void>;
  register: (fullName: string, email: string, password: string) => Promise<void>;
  registerWithOtp: (payload: {
    full_name: string;
    mobile_number: string;
    email?: string;
    password: string;
    verification_token?: string;
    otp?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const refreshUser = useCallback(async () => {
    const token = getStoredAccessToken();
    const refreshToken = getStoredRefreshToken();
    if (!token && !refreshToken) {
      setUser(null);
      setLoading(false);
      return;
    }

    const cached = getCachedUser();
    if (cached) {
      setUser(cached);
      setLoading(false);
    }

    try {
      const me = await api.me();
      setUser(me);
      storeCachedUser(me);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearTokens();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (identifier: string, password: string) => {
    const res = await api.login({ identifier, password });
    storeTokens(res.access_token, res.refresh_token);
    storeCachedUser(res.user);
    setUser(res.user);
    router.push("/dashboard");
  };

  const loginWithOtp = async (
    mobileNumber: string,
    otpOrToken: { otp?: string; verification_token?: string }
  ) => {
    const res = await api.loginWithOtp({ mobile_number: mobileNumber, ...otpOrToken });
    storeTokens(res.access_token, res.refresh_token);
    storeCachedUser(res.user);
    setUser(res.user);
    router.push("/dashboard");
  };

  const register = async (fullName: string, email: string, password: string) => {
    const res = await api.register({ full_name: fullName, email, password });
    storeTokens(res.access_token, res.refresh_token);
    storeCachedUser(res.user);
    setUser(res.user);
    router.push("/dashboard");
  };

  const registerWithOtp = async (payload: {
    full_name: string;
    mobile_number: string;
    email?: string;
    password: string;
    verification_token?: string;
    otp?: string;
  }) => {
    const res = await api.registerWithOtp(payload);
    storeTokens(res.access_token, res.refresh_token);
    storeCachedUser(res.user);
    setUser(res.user);
    router.push("/dashboard");
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore if token already expired
    } finally {
      clearTokens();
      setUser(null);
      router.push("/login");
    }
  };

  const currencySymbol = user?.settings?.currency_symbol || "₹";
  const currencyCode = user?.settings?.currency_code || "INR";

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        currencySymbol,
        currencyCode,
        login,
        loginWithOtp,
        register,
        registerWithOtp,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
