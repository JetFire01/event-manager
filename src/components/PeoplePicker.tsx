"use client";

import { useState } from "react";
import { useLang, t } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";

export type PickedPerson = { username: string; exists: boolean | null; nickname: string | null };

function normalize(input: string): string | null {
  const u = input.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_]{4,32}$/.test(u) ? u : null;
}

// Поле «Участники»: вводим @username из Telegram, получаем список «чипов».
// Кто уже входил в Tusovka — добавится сразу; остальным придёт приглашение при первом входе.
export function PeoplePicker({
  value,
  onChange,
}: {
  value: PickedPerson[];
  onChange: (people: PickedPerson[]) => void;
}) {
  const { lang } = useLang();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  async function addFromInput() {
    setError("");
    const tokens = input.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) return;
    const bad = tokens.filter((tok) => !normalize(tok));
    if (bad.length) {
      setError(`${t("people.invalid", lang)}: ${bad.join(", ")}`);
      return;
    }
    const fresh = [...new Set(tokens.map((tok) => normalize(tok)!))].filter(
      (u) => !value.some((p) => p.username === u)
    );
    setInput("");
    if (!fresh.length) return;

    const added: PickedPerson[] = fresh.map((username) => ({ username, exists: null, nickname: null }));
    let next = [...value, ...added];
    onChange(next);

    // Подтягиваем, кто уже есть в Tusovka — только для подсказки в чипе.
    const looked = await Promise.all(
      fresh.map(async (username) => {
        try {
          const r = await fetch(`/api/users/lookup?username=${encodeURIComponent(username)}`);
          const d = await r.json();
          return { username, exists: !!d.exists, nickname: d.nickname ?? null };
        } catch {
          return { username, exists: null, nickname: null };
        }
      })
    );
    next = next.map((p) => looked.find((l) => l.username === p.username) ?? p);
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-text-primary">{t("people.title", lang)}</label>
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "," || e.key === " ") {
              e.preventDefault();
              addFromInput();
            }
          }}
          onBlur={() => input.trim() && addFromInput()}
          placeholder="@username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="flex-1 px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
        />
        <Button type="button" variant="secondary" onClick={addFromInput}>
          {t("people.add", lang)}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {value.map((p) => (
            <span
              key={p.username}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full bg-surface text-sm text-text-primary border border-border-light"
            >
              <span>@{p.username}</span>
              <span className="text-xs text-text-secondary">
                {p.exists === null
                  ? "…"
                  : p.exists
                    ? `· ${p.nickname}`
                    : `· ${t("people.willInvite", lang)}`}
              </span>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.username !== p.username))}
                className="w-5 h-5 rounded-full text-text-tertiary hover:text-text-primary hover:bg-surface-card leading-none"
                aria-label={t("people.remove", lang)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-text-secondary">{t("people.hint", lang)}</p>
    </div>
  );
}
