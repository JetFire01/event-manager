"use client";

import { useState } from "react";
import { useEventDetails } from "@/components/event/EventContext";
import { eventApi } from "@/lib/event-api";
import { t, useLang, serverError } from "@/lib/i18n";

// Добавить / изменить / удалить позицию раздела и обновить страницу.
export function useItemActions() {
  const { lang } = useLang();
  const { event, refresh } = useEventDetails();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(blockId: string, itemId: string | undefined, name: string, data: Record<string, unknown>) {
    if (!event || saving) return false;
    setSaving(true);
    setError("");
    const res = itemId
      ? await eventApi.updateItem(event.id, blockId, itemId, name, data)
      : await eventApi.addItem(event.id, blockId, name, data);
    setSaving(false);
    if (!res.ok) {
      setError(serverError(res.error, lang) || t("section.error", lang));
      return false;
    }
    await refresh();
    return true;
  }

  async function remove(blockId: string, itemId: string, name: string) {
    if (!event || !confirm(t("section.deleteConfirm", lang).replace("{name}", name))) return;
    setError("");
    const res = await eventApi.deleteItem(event.id, blockId, itemId);
    if (!res.ok) setError(serverError(res.error, lang) || t("section.error", lang));
    await refresh();
  }

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError("");
    const res = await action();
    if (!res.ok) setError(serverError(("error" in res && res.error) || "", lang) || t("section.error", lang));
    await refresh();
  }

  return { error, setError, saving, save, remove, run };
}
