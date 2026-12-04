"use client";

import { useState } from "react";
import { useLang, t, serverError } from "@/lib/i18n";
import { copyText } from "@/lib/clipboard";
import { Segmented } from "@/components/ui/Segmented";
import { AccessMode, EVENT_PASSWORD_MIN } from "@/components/EventAccess";

// Номер тусовки для приглашения и (только организатору) настройка доступа.
export function OverviewAccess({
  eventId,
  code,
  hasPassword,
  canEdit,
  onChanged,
}: {
  eventId: string;
  code: string | null;
  hasPassword: boolean;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const { lang } = useLang();
  const current: AccessMode = hasPassword ? "password" : "open";
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<AccessMode>(current);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = mode !== current || (mode === "password" && password !== "");

  async function copy() {
    if (!code || !(await copyText(code))) return;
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
            onClick={copy}
            className="h-[30px] px-3.5 rounded-full bg-accent-soft text-accent text-sm font-semibold"
          >
            {copied ? t("access.copied", lang) : t("access.copy", lang)}
          </button>
        )}
      </div>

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
