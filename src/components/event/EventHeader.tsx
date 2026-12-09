"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLang, t } from "@/lib/i18n";
import { useAuth } from "@/hooks/useAuth";
import { EventDetails } from "./EventContext";

// Название и описание над разделами: описание — справа от названия, длинное переносится под
// него. Так полоса разделов стоит выше. Тип тусовки (шаблон) выбирается один раз — при создании,
// поэтому здесь его нет.
export function EventHeader({ event, onChanged }: { event: EventDetails; onChanged: () => void }) {
  const { lang } = useLang();
  const { user } = useAuth();
  const archived = !!event.archivedAt;
  const [editingDesc, setEditingDesc] = useState(false);
  const [descText, setDescText] = useState("");

  async function patch(body: Record<string, unknown>) {
    await fetch(`/api/events/${event.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    onChanged();
  }

  function startEditingDesc() {
    if (archived) return;
    setDescText(event.description || "");
    setEditingDesc(true);
  }

  // Описание (или «Добавить описание») в строке названия; при правке поле — под ним.
  const inline = editingDesc ? null : event.description ? (
    <p
      className="min-w-0 text-base text-text-secondary cursor-pointer hover:text-text-primary transition-colors whitespace-pre-line break-words"
      onClick={startEditingDesc}
    >
      {event.description}
    </p>
  ) : archived ? null : (
    <button className="text-sm text-accent hover:underline" onClick={startEditingDesc}>
      {t("event.addDescription", lang)}
    </button>
  );

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="min-w-0 text-2xl leading-8 font-bold text-text-primary break-words">{event.title}</h1>
        {inline}
      </div>
      {archived && (
        <div className="mt-3 px-4 py-3 rounded-[var(--radius-apple)] bg-surface-card text-[15px] text-text-secondary">
          {t("event.archived", lang)}
          {user?.userId === event.createdBy && (
            <button
              type="button"
              onClick={() => patch({ archived: false })}
              className="block mt-1 text-accent hover:opacity-70"
            >
              {t("event.unarchive", lang)}
            </button>
          )}
        </div>
      )}
      {editingDesc && (
        <div className="mt-2 space-y-2">
          <textarea
            value={descText}
            onChange={(e) => setDescText(e.target.value)}
            placeholder={t("stats.descriptionPlaceholder", lang)}
            rows={3}
            autoFocus
            className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary placeholder:text-text-tertiary text-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent resize-none"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={async () => {
                await patch({ description: descText.trim() });
                setEditingDesc(false);
              }}
            >
              {t("admin.save", lang)}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditingDesc(false)}>
              {t("admin.cancel", lang)}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
