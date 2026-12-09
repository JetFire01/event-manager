"use client";

import { useEffect, useState } from "react";
import { useLang, t, serverError } from "@/lib/i18n";
import { copyText } from "@/lib/clipboard";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { AccessMode, EVENT_PASSWORD_MIN } from "@/components/EventAccess";
import { CURRENCIES, type Currency } from "@/lib/currency";

interface BotInfo {
  bot: string | null;
  inviteUrl: string | null;
  chatLinked: boolean;
}

// Номер тусовки и ссылка-приглашение через бота (ⓘ рядом — как работает ссылка и как
// подключить бота к общему чату) и (только организатору) настройка доступа и валюта.
export function OverviewAccess({
  eventId,
  code,
  hasPassword,
  currency,
  canEdit,
  archived,
  onChanged,
}: {
  eventId: string;
  code: string | null;
  hasPassword: boolean;
  currency: Currency;
  canEdit: boolean;
  archived: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const { lang } = useLang();
  const current: AccessMode = hasPassword ? "password" : "open";
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [info, setInfo] = useState(false);
  const [bot, setBot] = useState<BotInfo | null>(null);
  const [mode, setMode] = useState<AccessMode>(current);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = mode !== current || (mode === "password" && password !== "");
  // Валюта сохраняется сразу по нажатию; пока сервер отвечает — уже выбранная.
  const [pickedCurrency, setPickedCurrency] = useState<Currency | null>(null);

  async function changeCurrency(next: Currency) {
    if (next === currency) return;
    setStatus(null);
    setPickedCurrency(next);
    const res = await fetch(`/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currency: next }),
    }).catch(() => null);
    if (res?.ok) {
      await onChanged();
    } else {
      const data = await res?.json().catch(() => ({}));
      setStatus({ ok: false, text: serverError(data?.error ?? "", lang) || t("access.error", lang) });
    }
    setPickedCurrency(null);
  }

  // Подпись ссылки зависит от пароля — после смены доступа берём новую (botVersion).
  const [botVersion, setBotVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch(`/api/events/${eventId}/telegram`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: BotInfo | null) => {
        if (alive && data) setBot(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [eventId, botVersion]);

  async function copy(what: "code" | "link", text: string | null | undefined) {
    if (!text || !(await copyText(text))) return;
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  }

  async function save() {
    setStatus(null);
    if (mode === "password" && password.length < EVENT_PASSWORD_MIN) {
      setStatus({ ok: false, text: t("access.passwordMin", lang) });
      return;
    }
    const res = await fetch(`/api/events/${eventId}/access`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "open" ? { open: true } : { password }),
    });
    if (res.ok) {
      setPassword("");
      setStatus({ ok: true, text: t("access.saved", lang) });
      onChanged();
      setBotVersion((v) => v + 1);
    } else {
      const data = await res.json().catch(() => ({}));
      setStatus({ ok: false, text: serverError(data.error ?? "", lang) || t("access.error", lang) });
    }
  }

  return (
    <div>
      <div className="text-[13px] text-text-secondary">{t("access.code", lang)}</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-3">
        <span className="text-[34px] font-bold tracking-[0.04em] tabular-nums text-accent select-all">
          {code ? `${code.slice(0, 3)} ${code.slice(3)}` : "—"}
        </span>
        {code && (
          <button
            type="button"
            onClick={() => copy("code", code)}
            className="h-[30px] px-3.5 rounded-full bg-accent-soft text-accent text-sm font-semibold"
          >
            {copied === "code" ? t("access.copied", lang) : t("access.copy", lang)}
          </button>
        )}
      </div>

      {bot?.inviteUrl && (
        <div className="mt-3">
          <div className="text-[13px] text-text-secondary">{t("access.inviteLink", lang)}</div>
          <div className="mt-0.5 flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-[15px] text-text-primary select-all">
              {bot.inviteUrl.replace(/^https:\/\//, "")}
            </span>
            <button
              type="button"
              onClick={() => setInfo(true)}
              aria-label={t("access.inviteInfo", lang)}
              title={t("access.inviteInfo", lang)}
              className="shrink-0 -mr-1 size-[30px] flex items-center justify-center text-accent hover:opacity-70 transition-opacity"
            >
              <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
                <circle cx="11" cy="11" r="9.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="11" cy="6.75" r="1.25" fill="currentColor" />
                <path d="M11 10v6.25" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => copy("link", bot.inviteUrl)}
              className="shrink-0 h-[30px] px-3.5 rounded-full bg-accent-soft text-accent text-sm font-semibold"
            >
              {copied === "link" ? t("access.copied", lang) : t("access.copyLink", lang)}
            </button>
          </div>
        </div>
      )}
      {info && bot && (
        <Sheet title={t("access.inviteLink", lang)} cancelLabel={t("access.close", lang)} onClose={() => setInfo(false)}>
          <SheetGroup>
            <SheetRow className="py-3 text-[15px] text-text-primary">{t("access.inviteLinkHint", lang)}</SheetRow>
          </SheetGroup>
          {bot.bot && code && !archived && (
            <SheetGroup>
              <SheetRow className="py-3 text-[15px] text-text-primary">
                {bot.chatLinked
                  ? t("access.chatLinked", lang)
                  : t("access.chatHint", lang).replace("{bot}", `@${bot.bot}`).replace("{code}", code)}
              </SheetRow>
            </SheetGroup>
          )}
        </Sheet>
      )}

      {canEdit && (
        <>
          <div className="mt-3.5 flex flex-wrap items-center gap-3">
            <span className="text-[15px] text-text-primary">{t("access.title", lang)}</span>
            <Segmented
              size="sm"
              label={t("access.title", lang)}
              value={mode}
              onChange={(m) => {
                setMode(m);
                setStatus(null);
              }}
              options={[
                { value: "open", label: t("access.open", lang) },
                { value: "password", label: t("access.withPassword", lang) },
              ]}
            />
            <button
              type="button"
              onClick={save}
              disabled={!changed}
              className="ml-auto h-[30px] px-4 rounded-full bg-accent text-white text-sm font-semibold disabled:opacity-40"
            >
              {t("access.save", lang)}
            </button>
          </div>
          {mode === "password" && (
            <div className="mt-3">
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t(hasPassword ? "access.newPassword" : "access.password", lang)}
                aria-label={t(hasPassword ? "access.newPassword" : "access.password", lang)}
                autoComplete="off"
                maxLength={100}
                className="w-full h-9 px-3 bg-surface rounded-[10px] text-[15px] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent/50"
              />
              <p className="mt-1 text-xs text-text-secondary">{t("access.passwordHint", lang)}</p>
            </div>
          )}
          {!archived && (
            <div className="mt-3 flex items-center gap-3">
              <span className="text-[15px] text-text-primary">{t("currency.title", lang)}</span>
              <Segmented
                size="sm"
                label={t("currency.title", lang)}
                value={pickedCurrency ?? currency}
                onChange={changeCurrency}
                options={CURRENCIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          )}
          {status && (
            <p className={`mt-2 text-[13px] ${status.ok ? "text-text-secondary" : "text-destructive"}`}>
              {status.text}
            </p>
          )}
        </>
      )}
    </div>
  );
}
