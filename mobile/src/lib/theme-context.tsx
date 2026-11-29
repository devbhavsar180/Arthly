import React, { createContext, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mobileApi } from "@/lib/api";

export type ThemeMode = "light" | "dark";

export const THEME_COLORS = {
  light: {
    ivory: "#F8FAFC",
    surface: "#FFFFFF",
    border: "#E2E8F0",
    text: "#0F172A",
    textMuted: "#64748B",
    textLight: "#94A3B8",
    brand: "#2563EB",
    brandDark: "#1E3A8A",
    brandSoft: "#EFF6FF",
    indigo: "#4F46E5",
    sage: "#10B981",
    sageSoft: "#ECFDF5",
    rose: "#E11D48",
    roseSoft: "#FFF1F2",
    amber: "#D97706",
    amberSoft: "#FFFBEB",
    success: "#10B981",
    danger: "#E11D48",
  },
  dark: {
    ivory: "#090D16",
    surface: "#111827",
    border: "#1F2937",
    text: "#F9FAFB",
    textMuted: "#9CA3AF",
    textLight: "#6B7280",
    brand: "#3B82F6",
    brandDark: "#60A5FA",
    brandSoft: "#1E293B",
    indigo: "#6366F1",
    sage: "#10B981",
    sageSoft: "#064E3B",
    rose: "#F43F5E",
    roseSoft: "#4C0519",
    amber: "#F59E0B",
    amberSoft: "#451A03",
    success: "#10B981",
    danger: "#F43F5E",
  },
};

interface ThemeContextValue {
  theme: ThemeMode;
  colors: typeof THEME_COLORS.light;
  logoSource: any;
  setTheme: (t: ThemeMode) => void;
  toggleTheme: () => void;
}

const STORAGE_KEY = "arthly_theme_preference";

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("light");

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (stored === "dark" || stored === "light") {
          setThemeState(stored);
        }
      })
      .catch(() => {});
  }, []);

  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    AsyncStorage.setItem(STORAGE_KEY, newTheme).catch(() => {});
    mobileApi.updateTheme({ theme: newTheme }).catch(() => {});
  };

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  const colors = THEME_COLORS[theme];
  const logoSource =
    theme === "dark"
      ? require("../../assets/logo-dark.png")
      : require("../../assets/logo-light.png");

  return (
    <ThemeContext.Provider value={{ theme, colors, logoSource, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: "light" as ThemeMode,
      colors: THEME_COLORS.light,
      logoSource: require("../../assets/logo-light.png"),
      setTheme: () => {},
      toggleTheme: () => {},
    };
  }
  return ctx;
}
