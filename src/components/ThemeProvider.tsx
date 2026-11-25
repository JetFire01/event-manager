"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, ReactNode } from "react";

export type Theme = "light" | "dark";
// "system" — следуем настройке ОС (prefers-color-scheme) и переключаемся вместе с ней.
export type ThemePref = "system" | Theme;

const STORAGE_KEY = "tusovka-theme";
const MEDIA = "(prefers-color-scheme: dark)";

const ThemeContext = createContext<{
  theme: Theme;
  pref: ThemePref;
  setPref: (pref: ThemePref) => void;
}>({
  theme: "light",
  pref: "system",
  setPref: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

// --- выбранный режим (localStorage) ---
const prefListeners = new Set<() => void>();

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function writePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
  } catch {}
  prefListeners.forEach((l) => l());
}

function subscribePref(cb: () => void) {
  prefListeners.add(cb);
  window.addEventListener("storage", cb); // смена в другой вкладке
  return () => {
    prefListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

// --- тема системы ---
function subscribeSystem(cb: () => void) {
  const mq = window.matchMedia(MEDIA);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const pref = useSyncExternalStore(subscribePref, readPref, () => "system" as ThemePref);
  const systemDark = useSyncExternalStore(
    subscribeSystem,
    () => window.matchMedia(MEDIA).matches,
    () => false
  );
  const theme: Theme = pref === "system" ? (systemDark ? "dark" : "light") : pref;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, pref, setPref: writePref }}>
      {children}
    </ThemeContext.Provider>
  );
}
