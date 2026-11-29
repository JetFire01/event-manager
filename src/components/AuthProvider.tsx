"use client";

import { useState, useEffect, useCallback, ReactNode } from "react";
import { AuthContext, AuthUser } from "@/hooks/useAuth";
import { useLang, t } from "@/lib/i18n";

// Раньше PIN хранился в localStorage — чистим за старыми версиями.
const LEGACY_STORAGE_KEY = "tusovka-auth";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [unavailable, setUnavailable] = useState(false);
  const { lang } = useLang();

  // false — сервер не ответил: кто вошёл, неизвестно, текущее состояние не меняем.
  const loadUser = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/auth/me");
      if (!res.ok) return false;
      const data = await res.json();
      if (data.user) {
        setUser((prev) => ({
          userId: data.user.userId,
          nickname: data.user.nickname,
          pin: prev && prev.userId === data.user.userId ? prev.pin : undefined,
          telegramLinked: data.user.telegramLinked,
          telegramUsername: data.user.telegramUsername,
          isAdmin: !!data.user.isAdmin,
        }));
      } else {
        setUser(null);
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  const refresh = useCallback(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await sleep(1000);
      if (await loadUser()) return;
    }
  }, [loadUser]);

  // Первая загрузка: пока сервер не ответил, экран входа не показываем —
  // иначе сбой сервера выглядит как потерянная сессия.
  useEffect(() => {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    let cancelled = false;
    (async () => {
      for (let attempt = 0; !cancelled; attempt++) {
        const ok = await loadUser();
        if (cancelled) return;
        setUnavailable(!ok);
        if (ok) {
          setIsLoading(false);
          return;
        }
        await sleep(Math.min(5000, 1000 * 2 ** attempt));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadUser]);

  const login = useCallback(async (pin: string): Promise<boolean> => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });

    if (!res.ok) return false;

    const data = await res.json();
    const authUser: AuthUser = {
      userId: data.userId,
      nickname: data.nickname,
      pin,
    };
    setUser(authUser);
    return true;
  }, []);

  const register = useCallback(async (nickname: string): Promise<{ user?: AuthUser; error?: string }> => {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nickname }),
    });

    const data = await res.json();
    if (!res.ok) {
      return { error: data.error || "Ошибка регистрации" };
    }

    const authUser: AuthUser = {
      userId: data.userId,
      nickname: data.nickname,
      pin: data.pin,
    };
    setUser(authUser);
    return { user: authUser };
  }, []);

  const logout = useCallback(async () => {
    // Сначала дожидаемся удаления куки на сервере, и только потом «забываем»
    // пользователя — иначе страница успевает перезапросить данные со старой сессией.
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, login, register, logout, refresh, isLoading }}>
      {unavailable && (
        <div
          role="status"
          className="bg-amber-500/10 border-b border-amber-500/40 px-4 py-2 text-center text-sm text-text-primary"
        >
          {t("auth.unavailable", lang)}
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
}
