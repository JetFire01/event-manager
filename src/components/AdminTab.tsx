"use client";

import { useCallback, useEffect, useState } from "react";
import { useLang, t } from "@/lib/i18n";
import { Card, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

interface AdminEvent {
  id: string;
  title: string;
  code: string | null;
  hasPassword: boolean;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  creator: { nickname: string; telegramUsername: string | null } | null;
  participantCount: number;
  lastActivity: string;
}

const STALE_DAYS = 90;

function daysAgo(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

// Вкладка системного админа: все тусовки (только сводка) и удаление.
// Содержимое тусовок отсюда не открывается — это инструмент уборки, а не просмотра.
export function AdminTab() {
  const { lang } = useLang();
  const [events, setEvents] = useState<AdminEvent[] | null>(null);
  const [error, setError] = useState("");
  const [toDelete, setToDelete] = useState<AdminEvent | null>(null);
  const [confirm, setConfirm] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(() => {
    fetch("/api/admin/events")
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setEvents(await r.json());
      })
      .catch(() => setError(t("admin2.loadError", lang)));
  }, [lang]);

  useEffect(() => {
    load();
  }, [load]);

  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString(lang === "ru" ? "ru-RU" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  const ago = (iso: string) => {
    const d = daysAgo(iso);
    if (d <= 0) return t("admin2.today", lang);
    return t("admin2.daysAgo", lang).replace("{n}", String(d));
  };

  async function doDelete() {
    if (!toDelete) return;
    setDeleteError("");
    const res = await fetch(
      `/api/admin/events/${toDelete.id}?confirm=${encodeURIComponent(confirm.replace(/\D/g, ""))}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setToDelete(null);
      setConfirm("");
      load();
    } else {
      setDeleteError(t("admin2.confirmMismatch", lang));
    }
  }

  if (error) return <p className="text-destructive text-sm">{error}</p>;
  if (!events) return null;

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>
          {t("admin2.allEvents", lang)} ({events.length})
        </CardTitle>
        <p className="text-sm text-text-secondary mt-1">{t("admin2.hint", lang)}</p>
      </Card>

      {events.map((e) => {
        const stale = daysAgo(e.lastActivity) >= STALE_DAYS;
        return (
          <Card key={e.id}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-text-primary truncate">{e.title}</p>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  {e.code && (
                    <Badge variant="default">
                      № {e.code}
                      {e.hasPassword ? " 🔒" : ""}
                    </Badge>
                  )}
                  <Badge variant="accent">
                    {e.participantCount} {t("event.participants", lang)}
                  </Badge>
                  <Badge variant={stale ? "warning" : "default"}>
                    {t("admin2.lastActivity", lang)}: {ago(e.lastActivity)}
                  </Badge>
                </div>
                <p className="text-xs text-text-secondary mt-2">
                  {t("admin2.creator", lang)}:{" "}
                  {e.creator
                    ? `${e.creator.nickname}${e.creator.telegramUsername ? ` (@${e.creator.telegramUsername})` : ""}`
                    : "—"}
                  {" · "}
                  {t("admin2.created", lang)}: {fmt(e.createdAt)}
                  {e.startDate && (
                    <>
                      {" · "}
                      {t("admin2.dates", lang)}: {e.startDate}
                      {e.endDate && e.endDate !== e.startDate ? ` — ${e.endDate}` : ""}
                    </>
                  )}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive shrink-0"
                onClick={() => {
                  setToDelete(e);
                  setConfirm("");
                  setDeleteError("");
                }}
              >
                {t("event.delete", lang)}
              </Button>
            </div>
          </Card>
        );
      })}

      <Modal
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={t("admin2.deleteTitle", lang)}
      >
        {toDelete && (
          <form
            className="space-y-4"
            onSubmit={(ev) => {
              ev.preventDefault();
              doDelete();
            }}
          >
            <p className="text-sm text-text-secondary">
              {t("admin2.deleteWarning", lang)
                .replace("{title}", toDelete.title)
                .replace("{n}", String(toDelete.participantCount))}
            </p>
            <Input
              label={t("admin2.typeCode", lang).replace("{code}", toDelete.code ?? "")}
              value={confirm}
              onChange={(ev) => setConfirm(ev.target.value)}
              inputMode="numeric"
              placeholder={toDelete.code ?? ""}
              autoFocus
            />
            {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="destructive"
                disabled={confirm.replace(/\D/g, "") !== toDelete.code}
              >
                {t("admin2.deleteForever", lang)}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setToDelete(null)}>
                {t("admin.cancel", lang)}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
