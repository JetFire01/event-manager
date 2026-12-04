"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLang, t } from "@/lib/i18n";
import { useAuth } from "@/hooks/useAuth";
import { EventDetails } from "./EventContext";

interface TemplateInfo {
  id: string;
  name: string;
}

// Название, описание и тип тусовки над разделами (перенесено со «Статистики»).
export function EventHeader({ event, onChanged }: { event: EventDetails; onChanged: () => void }) {
  const { lang } = useLang();
  const { user } = useAuth();
  const archived = !!event.archivedAt;
  const [editingDesc, setEditingDesc] = useState(false);
  const [descText, setDescText] = useState("");
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [editingType, setEditingType] = useState(false);

  useEffect(() => {
    fetch("/api/event-templates")
      .then((r) => (r.ok ? r.json() : []))
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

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

  return (
    <div>
      <h1 className="text-2xl leading-8 font-bold text-text-primary break-words">{event.title}</h1>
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
      {editingDesc ? (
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
      ) : event.description ? (
        <p
          className="mt-1 text-base text-text-secondary cursor-pointer hover:text-text-primary transition-colors whitespace-pre-line break-words"
          onClick={startEditingDesc}
        >
          {event.description}
        </p>
      ) : archived ? null : (
        <button className="mt-1 text-sm text-accent hover:underline" onClick={startEditingDesc}>
          {t("event.addDescription", lang)}
        </button>
      )}

      <div className="mt-3">
        {editingType ? (
          <div className="flex items-center gap-2">
            <select
              value={event.eventTypeId || ""}
              onChange={async (e) => {
                await patch({ eventTypeId: e.target.value || null });
                setEditingType(false);
              }}
              className="px-3 py-1.5 bg-surface-card border border-border rounded-[8px] text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/50"
              autoFocus
            >
              <option value="">{t("templates.eventTypeNone", lang)}</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="ghost" onClick={() => setEditingType(false)}>
              {t("admin.cancel", lang)}
            </Button>
          </div>
        ) : (
          <button
            onClick={() => !archived && setEditingType(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[8px] bg-surface text-text-secondary hover:text-text-primary transition-colors border border-border"
          >
            <span>{t("templates.eventType", lang)}:</span>
            <span className="text-text-primary">
              {templates.find((tpl) => tpl.id === event.eventTypeId)?.name ||
                t("templates.eventTypeNone", lang)}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
