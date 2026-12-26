import React, { createContext, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mobileApi } from "@/lib/api";

export type ThemeMode = "light" | "dark";

export const THEME_COLORS = {
  light: {
    ivory: "#F8FAFC",
    surface: "#FFFFFF",
    surfaceAlt: "#F1F5F9",
    border: "#E2E8F0",
    divider: "#F1F5F9",
    text: "#0F172A",
    textMuted: "#64748B",
    textLight: "#94A3B8",
    brand: "#2563EB",
    brandDark: "#1E3A8A",
    brandSoft: "#EFF6FF",
    indigo: "#4F46E5",
    indigoSoft: "#EEF2FF",
    sage: "#10B981",
    sageSoft: "#ECFDF5",
    rose: "#E11D48",
    roseSoft: "#FFF1F2",
    amber: "#D97706",
    amberSoft: "#FFFBEB",
    success: "#10B981",
    danger: "#E11D48",
    heroBg: "#0F172A",
  },
  dark: {
    ivory: "#081210",
    surface: "#0F172A",
    surfaceAlt: "#1E293B",
    border: "#1E293B",
    divider: "#1E293B",
    text: "#F8FAFC",
    textMuted: "#94A3B8",
    textLight: "#64748B",
    brand: "#3B82F6",
    brandDark: "#60A5FA",
    brandSoft: "#172554",
    indigo: "#818CF8",
    indigoSoft: "#1E1B4B",
    sage: "#10B981",
    sageSoft: "#064E3B",
    rose: "#F43F5E",
    roseSoft: "#4C0519",
    amber: "#F59E0B",
    amberSoft: "#451A03",
    success: "#10B981",
    danger: "#F43F5E",
    heroBg: "#0F2922",
  },
};

export type AppThemeColors = typeof THEME_COLORS.dark;

interface ThemeContextValue {
  theme: ThemeMode;
  colors: AppThemeColors;
  logoSource: any;
  setTheme: (t: ThemeMode) => void;
  toggleTheme: () => void;
}

const STORAGE_KEY = "arthly_theme_preference";

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Dark Theme MUST be the default theme for every new user
  const [theme, setThemeState] = useState<ThemeMode>("dark");

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (stored === "light") {
          setThemeState("light");
        } else {
          setThemeState("dark");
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
  // Light theme shows green-background logo (logo-dark.png); Dark theme shows cream logo (logo-light.png)
  const logoSource =
    theme === "dark"
      ? require("../../assets/logo-light.png")
      : require("../../assets/logo-dark.png");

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
      theme: "dark" as ThemeMode,
      colors: THEME_COLORS.dark,
      logoSource: require("../../assets/logo-light.png"),
      setTheme: () => {},
      toggleTheme: () => {},
    };
  }
  return ctx;
}
