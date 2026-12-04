"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useLang, t, serverError } from "@/lib/i18n";

const POLL_MS = 2000;

// Заявка на вход: token отдаёт сервер, secret знает только этот браузер.
type Login = { url: string; token: string; secret: string };

type State =
  | { kind: "loading" }
  | ({ kind: "ready" } & Login)
  | ({ kind: "waiting" } & Login)
  | { kind: "error"; message: string };

function randomSecret(): string {
  // getRandomValues работает и по http (в отличие от crypto.randomUUID).
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Кнопка «Войти через Telegram» / «Привязать Telegram».
// Ссылку на бота получаем заранее, чтобы <a> открывался прямо по клику
// (иначе мобильный Safari блокирует window.open после await).
export function TelegramAuthButton({
  mode = "login",
  onDone,
  label,
}: {
  mode?: "login" | "link";
  onDone: () => void;
  label?: string;
}) {
  const { refresh } = useAuth();
  const { lang } = useLang();
  const [state, setState] = useState<State>({ kind: "loading" });
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const stopPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };

  // Номер попытки: смена значения перезапрашивает ссылку на бота.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const secret = randomSecret();
    fetch("/api/auth/telegram/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, secret }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.url || !data.token) {
          setState({ kind: "error", message: serverError(data.error ?? "", lang) || t("auth.telegramUnavailable", lang) });
        } else {
          setState({ kind: "ready", url: data.url, token: data.token, secret });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error", message: t("auth.telegramUnavailable", lang) });
      });
    return () => {
      cancelled = true;
      stopPolling();
    };
    // lang не в зависимостях: смена языка не должна создавать новую заявку.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, attempt]);

  function retry() {
    stopPolling();
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  // Текущая заявка — в ref, чтобы интервал опроса всегда видел актуальную.
  const loginRef = useRef<Login | null>(null);

  const checkStatus = useCallback(async () => {
    const login = loginRef.current;
    if (!login) return;
    try {
      const res = await fetch("/api/auth/telegram/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: login.token, secret: login.secret }),
      });
      const data = await res.json();
      if (data.status === "ok") {
        stopPolling();
        await refresh();
        onDoneRef.current();
      } else if (data.status === "failed") {
        stopPolling();
        setState({
          kind: "error",
          message:
            data.error === "telegram_taken"
              ? t("auth.telegramTaken", lang)
              : t("auth.telegramExpired", lang),
        });
      } else if (data.status === "expired") {
        stopPolling();
        setState({ kind: "error", message: t("auth.telegramExpired", lang) });
      }
    } catch {
      // временная ошибка сети — попробуем на следующем тике
    }
  }, [refresh, lang]);

  function handleClick(login: Login) {
    loginRef.current = login;
    setState({ kind: "waiting", ...login });
    stopPolling();
    pollRef.current = setInterval(checkStatus, POLL_MS);
  }

  // Вернулись из Telegram — проверяем сразу, не дожидаясь тика.
  useEffect(() => {
    if (state.kind !== "waiting") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") checkStatus();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [state.kind, checkStatus]);

  const btnClass =
    "inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-medium " +
    "rounded-[var(--radius-apple)] bg-[#229ED9] text-white hover:bg-[#1c8cc2] " +
    "active:scale-[0.98] transition-all shadow-sm";

  if (state.kind === "error") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-destructive">{state.message}</p>
        <button type="button" className={btnClass} onClick={retry}>
          {t("auth.telegramRetry", lang)}
        </button>
      </div>
    );
  }

  if (state.kind === "loading") {
    return (
      <button type="button" className={btnClass + " opacity-60"} disabled>
        <TelegramIcon />
        {label ?? t("auth.telegram", lang)}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <a
        href={state.url}
        target="_blank"
        rel="noopener noreferrer"
        className={btnClass}
        onClick={() => handleClick({ url: state.url, token: state.token, secret: state.secret })}
      >
        <TelegramIcon />
        {label ?? t("auth.telegram", lang)}
      </a>
      <p className="text-xs text-text-secondary text-center">
        {state.kind === "waiting"
          ? t("auth.telegramWaiting", lang)
          : t("auth.telegramHint", lang)}
      </p>
    </div>
  );
}

function TelegramIcon() {
  // Простой значок «бумажный самолётик».
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21.5 3.6 2.9 10.8c-1.1.4-1.1 1.1-.2 1.4l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.4l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.4-1.5ZM9.9 14.6l-.4 4 -1.4-4.5 10.3-6.5-8.5 7Z" />
    </svg>
  );
}
