"use client";

import { useEffect, useState } from "react";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { t, useLang } from "@/lib/i18n";

// «Из шаблона» в режиме изменения транспорта, ночлега и активностей: список справочника
// (главная → «Шаблоны»). Выбранный шаблон только заполняет обычное окно добавления —
// дату, направление и остальное человек дописывает сам.

// Новая позиция, заполненная из шаблона: название и данные для окна добавления.
export type TemplatePreset = { name: string; data: Record<string, unknown> };

// Справочник грузится, когда включён режим изменения; null — ещё не загружен.
export function useDirectory<T extends { id: string; name: string }>(url: string, enabled: boolean): T[] | null {
  const [list, setList] = useState<T[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(url)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((rows) => {
        if (!cancelled) setList(Array.isArray(rows) ? rows : []);
      });
    return () => {
      cancelled = true;
    };
  }, [url, enabled]);
  return list;
}

export function TemplatePicker<T extends { id: string; name: string }>({
  items,
  subtitle,
  onPick,
  onClose,
}: {
  items: T[];
  subtitle: (item: T) => string;
  onPick: (item: T) => void;
  onClose: () => void;
}) {
  const { lang } = useLang();
  return (
    <Sheet title={t("section.fromTemplate", lang)} cancelLabel={t("section.cancel", lang)} onClose={onClose}>
      <SheetGroup>
        {items.map((item) => {
          const sub = subtitle(item);
          return (
            <SheetRow key={item.id} className="py-0">
              <button
                type="button"
                onClick={() => onPick(item)}
                className="w-full py-2.5 text-left hover:opacity-70 transition-opacity"
              >
                <span className="block text-[15px] text-text-primary break-words">{item.name}</span>
                {sub && <span className="block mt-0.5 text-[13px] text-text-secondary break-words">{sub}</span>}
              </button>
            </SheetRow>
          );
        })}
      </SheetGroup>
    </Sheet>
  );
}
