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

// Верх «Обзора»: карточка «Приглашение» — номер тусовки и «Скопировать ссылку» на
// приглашение через бота (ⓘ справа — как работает ссылка и как подключить бота к общему
// чату); рядом (только организатору) карточка настроек — валюта и доступ.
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
  const [copied, setCopied] = useState(false);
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

  async function copyLink(text: string) {
    if (!(await copyText(text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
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

  const card = "bg-surface-card rounded-2xl shadow-apple";
  return (
    <div className={`grid gap-3 ${canEdit ? "sm:grid-cols-2" : ""}`}>
      <section className={`${card} p-5`} data-card="invite">
        <div className="text-[13px] text-text-secondary">{t("access.code", lang)}</div>
        <div className="mt-0.5 text-[34px] leading-10 font-bold tracking-[0.04em] tabular-nums text-accent select-all">
          {code ? `${code.slice(0, 3)} ${code.slice(3)}` : "—"}
        </div>
        {bot?.inviteUrl && (
          <div className="mt-3 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => copyLink(bot.inviteUrl!)}
              className="shrink-0 h-[34px] px-4 rounded-full bg-accent-soft text-accent text-sm font-semibold"
            >
              {copied ? t("access.copied", lang) : t("access.copyLink", lang)}
            </button>
            <button
              type="button"
              onClick={() => setInfo(true)}
              aria-label={t("access.inviteInfo", lang)}
              title={t("access.inviteInfo", lang)}
              className="shrink-0 size-[30px] -ml-[3px] flex items-center justify-center text-accent hover:opacity-70 transition-opacity"
            >
              <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
                <circle cx="11" cy="11" r="9.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="11" cy="6.75" r="1.25" fill="currentColor" />
                <path d="M11 10v6.25" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        )}
      </section>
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
        // Настройки как в iOS: подпись слева, переключатель справа, между строками линия.
        <section className={`${card} px-5 pt-2 pb-5 flex flex-col`} data-card="settings">
          {!archived && (
            <div className="py-3 flex items-center justify-between gap-3 border-b border-border-light">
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
          <div className={`pt-3 flex flex-wrap items-center justify-between gap-3`}>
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
          </div>
          {mode === "password" && (
            <div className="pt-3">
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
          <div className="pt-2.5 flex justify-end">
            <button
              type="button"
              onClick={save}
              disabled={!changed}
              className="h-[34px] px-[18px] rounded-full bg-accent text-white text-sm font-semibold disabled:opacity-40"
            >
              {t("access.save", lang)}
            </button>
          </div>
          {status && (
            <p className={`mt-2 text-right text-[13px] ${status.ok ? "text-text-secondary" : "text-destructive"}`}>
              {status.text}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
