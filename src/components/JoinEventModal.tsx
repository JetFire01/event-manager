"use client";

import { useState } from "react";
import { useLang, t } from "@/lib/i18n";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

// «Присоединиться к тусовке»: номер, и если тусовка под паролем — пароль.
export function JoinEventModal({
  open,
  onClose,
  onJoined,
}: {
  open: boolean;
  onClose: () => void;
  onJoined: (eventId: string) => void;
}) {
  const { lang } = useLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [needPassword, setNeedPassword] = useState<string | null>(null); // название тусовки
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function reset() {
    setCode("");
    setPassword("");
    setNeedPassword(null);
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError(t("join.badCode", lang));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/events/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: digits, password: needPassword !== null ? password : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.eventId) {
        reset();
        onJoined(data.eventId);
        return;
      }
      if (data.passwordRequired) {
        const wasAsked = needPassword !== null;
        setNeedPassword(data.title ?? "");
        if (wasAsked) setError(t("join.wrongPassword", lang));
        return;
      }
      setError(
        res.status === 404
          ? t("join.notFound", lang)
          : res.status === 429
            ? t("join.tooMany", lang)
            : res.status === 400
              ? t("join.badCode", lang)
              : t("join.error", lang)
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={t("join.button", lang)}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Input
            label={t("join.code", lang)}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (needPassword !== null) {
                setNeedPassword(null);
                setPassword("");
              }
            }}
            placeholder="123 456"
            inputMode="numeric"
            maxLength={7}
            autoFocus
          />
          <p className="text-xs text-text-secondary">{t("join.codeHint", lang)}</p>
        </div>
        {needPassword !== null && (
          <div className="flex flex-col gap-1">
            <p className="text-sm text-text-primary">
              🔒 {t("join.passwordNeeded", lang).replace("{title}", needPassword)}
            </p>
            <Input
              type="password"
              label={t("join.password", lang)}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>
          {t("join.submit", lang)}
        </Button>
      </form>
    </Modal>
  );
}
