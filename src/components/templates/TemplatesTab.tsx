"use client";

import { useEffect, useState } from "react";
import { t, useLang, type TranslationKey } from "@/lib/i18n";
import { activitySummary, lodgingSummary, lowerFirst, transportSummary } from "@/lib/template-summary";
import { dishUnitLabel } from "@/lib/dish-units";
import { DishEditorModal, TemplateEditorModal } from "./EventDishSheets";
import { ActivitySheet, LodgingSheet, TransportSheet } from "./DirectorySheets";
import {
  loadList,
  parseList,
  type ActivityTemplateData,
  type DishData,
  type FoodNormProduct,
  type LodgingTemplateData,
  type TemplateData,
  type TransportTemplateData,
} from "./data";

// Главная → «Шаблоны» (макет docs/specs/templates): пилюли пяти справочников, у каждого
// просмотр → «Изменить» → окно. Справочники общие для всех вошедших.

type Tab = "events" | "transport" | "lodging" | "dishes" | "activities";

const TABS: { id: Tab; url: string; label: TranslationKey; empty: TranslationKey }[] = [
  { id: "events", url: "/api/event-templates", label: "templates.subEvents", empty: "templates.empty" },
  { id: "transport", url: "/api/transport-templates", label: "templates.subTransport", empty: "transportTpl.empty" },
  { id: "lodging", url: "/api/lodging-templates", label: "templates.subLodging", empty: "lodgingTpl.empty" },
  { id: "dishes", url: "/api/dishes", label: "templates.subDishes", empty: "dishes.empty" },
  { id: "activities", url: "/api/activity-templates", label: "templates.subActivities", empty: "activityTpl.empty" },
];

interface Lists {
  events: TemplateData[];
  transport: TransportTemplateData[];
  lodging: LodgingTemplateData[];
  dishes: DishData[];
  activities: ActivityTemplateData[];
}

const EMPTY_LISTS: Lists = { events: [], transport: [], lodging: [], dishes: [], activities: [] };

// Открытое окно: вкладка и шаблон ("new" — новый).
type Open = { [K in Tab]: { tab: K; item: Lists[K][number] | "new" } }[Tab];

export function TemplatesTab() {
  const { lang } = useLang();
  const [tab, setTab] = useState<Tab>("events");
  const [editing, setEditing] = useState(false);
  const [lists, setLists] = useState<Lists>(EMPTY_LISTS);
  const [open, setOpen] = useState<Open | null>(null);

  async function refresh(id: Tab) {
    const list = await loadList(TABS.find((x) => x.id === id)!.url);
    if (list) setLists((prev) => ({ ...prev, [id]: list }));
  }

  useEffect(() => {
    let cancelled = false;
    for (const { id, url } of TABS) {
      loadList(url).then((list) => {
        if (list && !cancelled) setLists((prev) => ({ ...prev, [id]: list }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  function switchTab(id: Tab) {
    setTab(id);
    setEditing(false);
  }

  async function remove(id: string, name: string) {
    if (!confirm(t("templates.deleteNamed", lang).replace("{name}", name))) return;
    await fetch(`${TABS.find((x) => x.id === tab)!.url}/${id}`, { method: "DELETE" }).catch(() => null);
    refresh(tab);
  }

  // Строки текущей вкладки: название и серая подпись.
  const rows: { id: string; name: string; subtitle: string; edit: () => void }[] = (() => {
    switch (tab) {
      case "events":
        return lists.events.map((x) => ({ id: x.id, name: x.name, subtitle: "", edit: () => setOpen({ tab, item: x }) }));
      case "transport":
        return lists.transport.map((x) => ({
          id: x.id,
          name: x.name,
          subtitle: transportSummary(x, lang),
          edit: () => setOpen({ tab, item: x }),
        }));
      case "lodging":
        return lists.lodging.map((x) => ({
          id: x.id,
          name: x.name,
          subtitle: lodgingSummary(x, lang),
          edit: () => setOpen({ tab, item: x }),
        }));
      case "dishes":
        return lists.dishes.map((x) => ({
          id: x.id,
          name: x.name,
          subtitle: parseList<FoodNormProduct>(x.ingredients)
            .map((p) => [lowerFirst(p.product), p.quantity, p.quantity && dishUnitLabel(p.unit, lang)].filter(Boolean).join(" "))
            .join(" · "),
          edit: () => setOpen({ tab, item: x }),
        }));
      case "activities":
        return lists.activities.map((x) => ({
          id: x.id,
          name: x.name,
          subtitle: activitySummary(x, lang),
          edit: () => setOpen({ tab, item: x }),
        }));
    }
  })();

  const current = TABS.find((x) => x.id === tab)!;
  const caption = [t(current.label, lang), rows.length, tab === "dishes" && t("dishes.perPerson", lang)]
    .filter((x) => x !== false)
    .join(" · ");

  function closeAndRefresh(id: Tab) {
    setOpen(null);
    refresh(id);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div role="group" aria-label={t("tab.templates", lang)} className="flex flex-wrap gap-2">
          {TABS.map(({ id, label }) => {
            const active = id === tab;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => switchTab(id)}
                className={`h-[34px] px-3.5 rounded-full border text-[14px] font-medium transition-colors ${
                  active
                    ? "bg-text-primary border-text-primary text-surface-card"
                    : "bg-surface-card border-border text-text-primary hover:bg-surface"
                }`}
              >
                {t(label, lang)}{" "}
                <span className={`text-[12px] ${active ? "opacity-60" : "text-text-secondary"}`}>
                  {lists[id].length}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-4 ml-auto">
          {editing ? (
            <>
              <button
                type="button"
                onClick={() => setOpen({ tab, item: "new" } as Open)}
                className="text-[15px] font-semibold text-accent hover:opacity-70 transition-opacity"
              >
                {t("templates.add", lang)}
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="h-[30px] px-4 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover transition-colors"
              >
                {t("templates.done", lang)}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-[15px] font-semibold text-accent hover:opacity-70 transition-opacity"
            >
              {t("templates.edit", lang)}
            </button>
          )}
        </div>
      </div>

      {editing && (
        <div className="px-4 py-2.5 rounded-xl bg-accent-soft text-[13px] text-accent">
          {t("section.editMode", lang)}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="px-5 pt-1 text-[15px] text-text-secondary">{t(current.empty, lang)}</p>
      ) : (
        <section className="space-y-1.5">
          <p className="px-5 pt-1 text-[13px] font-medium text-text-secondary">{caption}</p>
          <ul className="bg-surface-card rounded-[var(--radius-apple-lg)] shadow-[var(--shadow-apple)] overflow-hidden">
            {rows.map((row) => (
              <li
                key={row.id}
                className="ml-5 pr-5 py-3 flex items-center justify-between gap-4 border-t border-border-light first:border-t-0"
              >
                <div className="min-w-0">
                  <p className="text-[15px] text-text-primary break-words">{row.name}</p>
                  {row.subtitle && (
                    <p className="mt-0.5 text-[13px] text-text-secondary break-words">{row.subtitle}</p>
                  )}
                </div>
                {editing && (
                  <div className="flex items-center gap-4 shrink-0 text-[15px]">
                    <button type="button" className="text-accent hover:opacity-70" onClick={row.edit}>
                      {t("templates.edit", lang)}
                    </button>
                    <button
                      type="button"
                      className="text-destructive hover:opacity-70"
                      onClick={() => remove(row.id, row.name)}
                    >
                      {t("templates.delete", lang)}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {open && <TemplateSheet open={open} onClose={() => setOpen(null)} onSaved={closeAndRefresh} />}
    </div>
  );
}

// Окно нужного справочника; key пересоздаёт его для другого шаблона.
function TemplateSheet({ open, onClose, onSaved }: { open: Open; onClose: () => void; onSaved: (tab: Tab) => void }) {
  const key = open.item === "new" ? "new" : open.item.id;
  const saved = () => onSaved(open.tab);
  switch (open.tab) {
    case "events":
      return (
        <TemplateEditorModal key={key} template={open.item === "new" ? null : open.item} onClose={onClose} onSaved={saved} />
      );
    case "transport":
      return <TransportSheet key={key} template={open.item === "new" ? null : open.item} onClose={onClose} onSaved={saved} />;
    case "lodging":
      return <LodgingSheet key={key} template={open.item === "new" ? null : open.item} onClose={onClose} onSaved={saved} />;
    case "dishes":
      return <DishEditorModal key={key} dish={open.item === "new" ? null : open.item} onClose={onClose} onSaved={saved} />;
    case "activities":
      return <ActivitySheet key={key} template={open.item === "new" ? null : open.item} onClose={onClose} onSaved={saved} />;
  }
}
