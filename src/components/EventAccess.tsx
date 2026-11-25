"use client";

import { useState } from "react";
import { useLang, t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardTitle } from "@/components/ui/Card";

export const EVENT_PASSWORD_MIN = 4;

export type AccessMode = "open" | "password";

// Переключатель «Открытый / С паролем» + поле пароля.
export function EventAccessFields({
  mode,
  onModeChange,
  password,
  onPasswordChange,
  passwordLabel,
}: {
  mode: AccessMode;
  onModeChange: (m: AccessMode) => void;
  password: string;
  onPasswordChange: (p: string) => void;
  passwordLabel?: string;
}) {
  const { lang } = useLang();
  const option = (value: AccessMode, label: string) => (
    <label className="flex items-center gap-2 text-sm text-text-primary cursor-pointer">
      <input
        type="radio"
        name="event-access"
        checked={mode === value}
        onChange={() => onModeChange(value)}
        className="accent-[var(--color-accent,#007aff)]"
      />
      {label}
    </label>
  );

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-text-primary">{t("access.title", lang)}</span>
      {option("open", t("access.open", lang))}
      {option("password", t("access.withPassword", lang))}
      {mode === "password" && (
        <div className="flex flex-col gap-1">
          <Input
            type="text"
            label={passwordLabel ?? t("access.password", lang)}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            autoComplete="off"
            maxLength={100}
          />
          <p className="text-xs text-text-secondary">{t("access.passwordHint", lang)}</p>
        </div>
      )}
    </div>
  );
}

// Карточка в админке ивента: номер для приглашения и настройки доступа.
export function EventAccessCard({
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
  onChanged?: () => void;
}) {
  const { lang } = useLang();
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<AccessMode>(hasPassword ? "password" : "open");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function copy() {
    if (!code) return;
    try {
      // clipboard API работает только по https/localhost — по http молча не копируем.
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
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
      onChanged?.();
    } else {
      const data = await res.json().catch(() => ({}));
      setStatus({ ok: false, text: data.error || t("access.error", lang) });
    }
  }

  const formatted = code ? `${code.slice(0, 3)} ${code.slice(3)}` : "—";

  return (
    <Card>
      <CardTitle>{t("access.code", lang)}</CardTitle>
      <div className="mt-3 flex items-center gap-3 flex-wrap">
        <span className="text-3xl font-bold tracking-wider text-accent tabular-nums select-all">
          {formatted}
        </span>
        {code && (
          <Button size="sm" variant="secondary" onClick={copy}>
            {copied ? t("access.copied", lang) : t("access.copy", lang)}
          </Button>
        )}
        <span className="text-xs text-text-secondary">
          {hasPassword ? "🔒 " + t("access.nowPassword", lang) : t("access.nowOpen", lang)}
        </span>
      </div>
      <p className="text-xs text-text-secondary mt-2">{t("access.shareHint", lang)}</p>

      {canEdit && (
        <div className="mt-4 pt-4 border-t border-border-light flex flex-col gap-3">
          <EventAccessFields
            mode={mode}
            onModeChange={(m) => {
              setMode(m);
              setStatus(null);
            }}
            password={password}
            onPasswordChange={setPassword}
            passwordLabel={hasPassword ? t("access.newPassword", lang) : undefined}
          />
          <div className="flex items-center gap-3">
            <Button size="sm" onClick={save}>
              {t("access.save", lang)}
            </Button>
            {status && (
              <span className={`text-sm ${status.ok ? "text-text-secondary" : "text-destructive"}`}>
                {status.text}
              </span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
