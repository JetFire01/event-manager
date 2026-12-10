"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useLang, t, serverError } from "@/lib/i18n";
import { purchaseQuantityData } from "@/lib/quantity";

// Окно «ИИ-список покупок»: предлагает, что докупить по меню (расчёт — src/lib/trip-shopping.ts),
// после одобрения добавляет строки в «Общий список покупок». Показывает, какие блюда посчитаны
// по справочнику, какие подобрал ИИ и что уже есть в списке.
interface AIShoppingItem {
  name: string;
  quantity: string;
  notes?: string;
}

interface AIShoppingMeta {
  menuItemsCount: number;
  people: { min: number; max: number } | null; // сколько людей на месте в дни блюд
  fromDirectory: string[];
  fromAi: string[];
  missing: string[]; // нет в справочнике, и ИИ не ответил
  alreadyInList: string[];
  pastCommentsConsidered: number;
}

function MetaLine({ label, names, tone = "" }: { label: string; names: string[]; tone?: string }) {
  if (!names.length) return null;
  return (
    <p className="text-sm text-text-primary">
      <span className={`font-medium ${tone}`}>{label}:</span> {names.join(", ")}
    </p>
  );
}

export function AIShoppingListModal({
  open,
  onClose,
  eventId,
  foodBlockId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
  foodBlockId: string | null;
  onSaved?: () => void;
}) {
  const { lang } = useLang();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<AIShoppingItem[]>([]);
  const [rationale, setRationale] = useState<string>("");
  const [meta, setMeta] = useState<AIShoppingMeta | null>(null);
  const [extraInstructions, setExtraInstructions] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);

  const generate = useCallback(
    async (extra?: string) => {
      setLoading(true);
      setError(null);
      setSavedNotice(false);
      try {
        const res = await fetch(`/api/events/${eventId}/ai-shopping-list`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ extraInstructions: extra ?? extraInstructions }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(serverError(json?.error ?? "", lang) || t("ai.errorGeneric", lang));
          setItems([]);
          setRationale("");
          setMeta(null);
          return;
        }
        setItems(Array.isArray(json.items) ? json.items : []);
        setRationale(typeof json.rationale === "string" ? json.rationale : "");
        setMeta(json.meta ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : t("ai.errorGeneric", lang));
      } finally {
        setLoading(false);
      }
    },
    [eventId, extraInstructions, lang]
  );

  // Список запрашивается один раз при открытии окна (раньше, удалив все строки, человек
  // получал новый ответ ИИ вместо пустого списка). Окно монтируется заново при каждом
  // открытии (см. страницу «Еда»), поэтому сбрасывать состояние при закрытии не нужно.
  const requested = useRef(false);
  useEffect(() => {
    if (!open || requested.current) return;
    const timer = setTimeout(() => {
      requested.current = true;
      void generate();
    }, 0);
    return () => clearTimeout(timer);
  }, [open, generate]);

  function updateItem(idx: number, field: keyof AIShoppingItem, value: string) {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
    );
  }
  function removeItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }
  function addRow() {
    setItems((prev) => [...prev, { name: "", quantity: "", notes: "" }]);
  }

  async function approve() {
    setSaving(true);
    setError(null);
    try {
      let targetBlockId = foodBlockId;
      if (!targetBlockId) {
        const res = await fetch(`/api/events/${eventId}/blocks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "food",
            title: t("blockTitle.food", lang),
          }),
        });
        if (!res.ok) {
          setError(t("ai.errorGeneric", lang));
          setSaving(false);
          return;
        }
        const created = await res.json();
        targetBlockId = created.id;
      }
      const valid = items.filter((it) => it.name.trim() !== "");
      for (const it of valid) {
        await fetch(`/api/events/${eventId}/blocks/${targetBlockId}/items`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: it.name.trim(),
            data: {
              ...purchaseQuantityData(it.quantity), // «2 кг» → 2 и «kg»
              notes: it.notes || undefined,
            },
          }),
        });
      }
      setSavedNotice(true);
      onSaved?.();
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("ai.errorGeneric", lang));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-surface-card rounded-[var(--radius-apple-lg)] shadow-[var(--shadow-apple-lg)]">
        <div className="px-5 pt-5 pb-3 border-b border-border flex items-center justify-between sticky top-0 bg-surface-card z-10">
          <h2 className="text-lg font-semibold text-text-primary">
            {t("ai.modalTitle", lang)}
          </h2>
          <button
            onClick={onClose}
            className="text-text-tertiary hover:text-text-primary text-xl leading-none px-2"
            aria-label="close"
          >
            ×
          </button>
        </div>
        <div className="p-5 space-y-4">
          {meta && !loading && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-2 text-xs">
                {meta.people && (
                  <Badge variant="accent">
                    {t("ai.metaPeople", lang)}:{" "}
                    {meta.people.min === meta.people.max ? meta.people.min : `${meta.people.min}–${meta.people.max}`}
                  </Badge>
                )}
                <Badge variant="default">
                  {t("ai.metaMenu", lang)}: {meta.menuItemsCount}
                </Badge>
                {meta.fromAi.length > 0 && (
                  <Badge variant={meta.pastCommentsConsidered > 0 ? "warning" : "default"}>
                    {t("ai.metaPastComments", lang)}: {meta.pastCommentsConsidered}
                  </Badge>
                )}
              </div>
              <MetaLine label={t("ai.metaFromDirectory", lang)} names={meta.fromDirectory} tone="text-positive" />
              <MetaLine label={t("ai.metaFromAi", lang)} names={meta.fromAi} tone="text-accent" />
              <MetaLine label={t("ai.metaMissing", lang)} names={meta.missing} tone="text-destructive" />
              <MetaLine label={t("ai.metaInList", lang)} names={meta.alreadyInList} tone="text-text-secondary" />
            </div>
          )}

          {loading && (
            <div className="py-8 text-center text-sm text-text-secondary">
              <div className="inline-block w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin mr-2 align-middle" />
              {t("ai.generating", lang)}
            </div>
          )}

          {error && !loading && (
            <p className="text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-[var(--radius-apple)]">
              {error}
            </p>
          )}

          {!loading && items.length === 0 && !error && meta && (
            <p className="text-sm text-text-tertiary">
              {meta.alreadyInList.length ? t("ai.allInList", lang) : t("ai.empty", lang)}
            </p>
          )}

          {!loading && items.length > 0 && (
            <>
              {rationale && (
                <div className="p-3 rounded-[var(--radius-apple)] bg-surface border border-border">
                  <p className="text-xs uppercase tracking-wide text-text-secondary mb-1">
                    {t("ai.rationaleLabel", lang)}
                  </p>
                  <p className="text-sm text-text-primary whitespace-pre-wrap">
                    {rationale}
                  </p>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-text-secondary border-b border-border">
                      <th className="py-2 pr-2 w-2/5">{t("ai.colName", lang)}</th>
                      <th className="py-2 pr-2 w-1/5 min-w-[5.5rem]">{t("ai.colQty", lang)}</th>
                      <th className="py-2 pr-2 w-2/5">{t("ai.colNotes", lang)}</th>
                      <th className="py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, idx) => (
                      <tr key={idx} className="border-b border-border last:border-0">
                        <td className="py-1.5 pr-2">
                          <input
                            value={it.name}
                            onChange={(e) => updateItem(idx, "name", e.target.value)}
                            className="w-full px-2 py-1 bg-surface-card border border-border rounded-[6px] text-sm focus:outline-none focus:ring-2 focus:ring-accent/50"
                          />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            value={it.quantity}
                            onChange={(e) => updateItem(idx, "quantity", e.target.value)}
                            className="w-full px-2 py-1 bg-surface-card border border-border rounded-[6px] text-sm focus:outline-none focus:ring-2 focus:ring-accent/50"
                          />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            value={it.notes || ""}
                            onChange={(e) => updateItem(idx, "notes", e.target.value)}
                            className="w-full px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/50"
                          />
                        </td>
                        <td className="py-1.5 text-right">
                          <button
                            onClick={() => removeItem(idx)}
                            className="text-text-tertiary hover:text-destructive px-1"
                            title="×"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                onClick={addRow}
                className="text-sm text-accent hover:underline"
              >
                {t("ai.addRow", lang)}
              </button>
            </>
          )}

          {/* Пожелания читает только ИИ — нужны, если есть блюда не из справочника. */}
          {(!meta || meta.fromAi.length > 0 || meta.missing.length > 0) && (
          <div className="space-y-1">
            <label className="text-xs text-text-secondary">
              {t("ai.extraHintLabel", lang)}
            </label>
            <input
              value={extraInstructions}
              onChange={(e) => setExtraInstructions(e.target.value)}
              placeholder={t("ai.extraHintPlaceholder", lang)}
              className="w-full px-3 py-1.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-sm focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
          </div>
          )}

          {savedNotice && (
            <p className="text-sm text-success bg-success/10 px-3 py-2 rounded-[var(--radius-apple)]">
              {t("ai.savedToFood", lang)}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
            <Button
              onClick={approve}
              disabled={loading || saving || items.length === 0}
              className="bg-blue-600 hover:bg-blue-700 text-white border border-blue-600"
            >
              {saving ? t("ai.saving", lang) : t("ai.approve", lang)}
            </Button>
            <Button
              variant="secondary"
              onClick={() => generate(extraInstructions)}
              disabled={loading || saving}
            >
              {t("ai.regenerate", lang)}
            </Button>
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              {t("ai.close", lang)}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
