"use client";

import { useSyncExternalStore, ReactNode } from "react";
import { LangContext, Lang } from "@/lib/i18n";

const STORAGE_KEY = "tusovka-lang";
const listeners = new Set<() => void>();

function readLang(): Lang {
  try {
    return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "ru";
  } catch {
    return "ru";
  }
}

function writeLang(lang: Lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb); // смена в другой вкладке
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function LangProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore(subscribe, readLang, () => "ru" as Lang);

  return (
    <LangContext.Provider value={{ lang, setLang: writeLang }}>
      {children}
    </LangContext.Provider>
  );
}
