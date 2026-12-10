"use client";

import { useLang, t } from "@/lib/i18n";
import { Input } from "@/components/ui/Input";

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
