"use client";

import { ReactNode, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useEventDetails, useMoney, useCurrency } from "@/components/event/EventContext";
import { Card, EmptyCard, ErrorText, PillSelect, SectionHeader } from "@/components/event/Section";
import { FieldRow, PersonField, TextAreaField, TextField, ToggleField } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { BuyStatus } from "@/components/event/BuyStatus";
import { SortableList } from "@/components/event/Sortable";
import { PriceSheet } from "@/components/event/PriceSheet";
import { Fade } from "@/components/ui/Fade";
import { AIShoppingListModal } from "@/components/event/AIShoppingListModal";
import { useDirectory } from "@/components/event/TemplatePicker";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { Segmented } from "@/components/ui/Segmented";
import { plural, t, useLang, serverError } from "@/lib/i18n";
import { Meal } from "@/lib/blocks";
import { mealLabel } from "@/components/MenuBlock";
import { formatDateRange } from "@/lib/overview";
import { buildMenu, Dish, Drink, drinkList, MEALS, MenuDay, Purchase, purchases } from "@/lib/food";
import { setDrinks } from "@/lib/alcohol";
import { formatDayAmount, type DayShopping } from "@/lib/day-shopping";
import { eventApi, parseJson, saveMyResponse } from "@/lib/event-api";
import { copyText } from "@/lib/clipboard";
import { compact, isBought, numText, payerId, str, toNumber, withPayer } from "@/lib/items";
import {
  type AlcoholUnit,
  formatNumber,
  parseNumber,
  parsePurchaseQuantity,
  purchaseQuantityData,
  type PurchaseUnit,
  unitLabel,
} from "@/lib/quantity";

type Lang = "ru" | "en";

const locale = (lang: Lang) => (lang === "ru" ? "ru-RU" : "en-GB");
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const weekday = (date: string, lang: Lang) => {
  const w = new Intl.DateTimeFormat(locale(lang), { weekday: "short", timeZone: "UTC" }).format(utc(date));
  return w.charAt(0).toUpperCase() + w.slice(1);
};

type DishSheetState = { day: MenuDay; meal: Meal; dish?: Dish };

// Страница «Еда и покупки»: меню, алкоголь, список покупок. Один режим изменения на всю
// страницу — его включает «Изменить» над любым блоком. Права у всех участников одинаковые.
export default function FoodPage() {
  const currency = useCurrency();
  const { lang } = useLang();
  const { user } = useAuth();
  const { event, refresh } = useEventDetails();
  const [editing, setEditing] = useState(false);
  const [dishSheet, setDishSheet] = useState<DishSheetState | null>(null);
  const [purchaseSheet, setPurchaseSheet] = useState<{ purchase?: Purchase } | null>(null);
  const [drinkSheet, setDrinkSheet] = useState<{ drink?: Drink } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [pricing, setPricing] = useState<Purchase | Drink | null>(null);
  const [copied, setCopied] = useState(false);
  const actions = useItemActions();
  const title = t("section.food", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const me = user.userId;
  const canEdit = !event.archivedAt;
  const menuBlock = event.blocks.find((b) => b.type === "menu");
  const foodBlock = event.blocks.find((b) => b.type === "food");
  const alcoholBlock = event.blocks.find((b) => b.type === "alcohol");
  const datesBlock = event.blocks.find((b) => b.type === "date_place");
  const weeks = buildMenu(event);
  const list = purchases(event, lang);
  const drinks = drinkList(event, me, lang);
  const boughtCount = list.filter((p) => p.bought).length;
  const closeSheets = () => {
    setDishSheet(null);
    setPurchaseSheet(null);
    setDrinkSheet(null);
    actions.setError("");
  };
  const anySheet = dishSheet || purchaseSheet || drinkSheet || importOpen || pricing;
  const startEditing = canEdit ? () => setEditing(true) : undefined;
  const editLink = !editing && startEditing && (
    <button type="button" onClick={startEditing} className="text-accent hover:opacity-70">
      {t("section.edit", lang)}
    </button>
  );
  // «Готово» есть у каждого блока, не только в заголовке раздела, — чтобы не листать наверх.
  const doneButton = editing && (
    <button
      type="button"
      onClick={() => setEditing(false)}
      className="h-8 px-3.5 rounded-full bg-accent text-white text-[13px] font-semibold"
    >
      {t("section.done", lang)}
    </button>
  );

  // «Куплю» / «Купил» у покупки или напитка.
  async function patchRow(p: Purchase | Drink, changes: Record<string, unknown>) {
    await actions.run(() => eventApi.updateItem(event!.id, p.blockId, p.id, p.name, { ...p.data, ...changes }));
  }

  // «Купил» без цены сначала спрашивает цену, как в «Вещах» и «Моих вещах».
  function markBought(p: Purchase | Drink) {
    if (p.cost > 0) return patchRow(p, { bought: true });
    actions.setError("");
    setPricing(p);
  }

  // Порядок строк сохраняется по блокам (обычно блок один).
  async function reorder(rows: { id: string; blockId: string }[], ids: string[]) {
    actions.setError("");
    const blockOf = new Map(rows.map((r) => [r.id, r.blockId]));
    for (const blockId of new Set(rows.map((r) => r.blockId))) {
      const res = await eventApi.reorderItems(event!.id, blockId, ids.filter((id) => blockOf.get(id) === blockId));
      if (!res.ok) {
        actions.setError(serverError(res.error, lang) || t("section.error", lang));
        await refresh();
        return false;
      }
    }
    await refresh();
    return true;
  }

  // «Пью / Не пью» меняет мой ответ на вопрос про алкоголь из опросника.
  async function setDrink(drink: Drink, value: boolean) {
    actions.setError("");
    const names = event!.blocks.find((b) => b.id === drink.blockId)?.items.map((i) => i.name) ?? [];
    const mine = event!.participants
      .find((p) => p.user.id === me)
      ?.surveyResponses.find((r) => r.blockId === drink.blockId);
    let res = await saveMyResponse(
      event!.id,
      drink.blockId,
      setDrinks(mine ? parseJson(mine.response) : undefined, names, drink.name, value),
      mine?.version ?? 0
    );
    // Ответ успели изменить в другом окне — применяем нажатие к свежему ответу.
    if (!res.ok && res.current) {
      res = await saveMyResponse(
        event!.id,
        drink.blockId,
        setDrinks(res.current.response, names, drink.name, value),
        res.current.version
      );
    }
    if (!res.ok) actions.setError(serverError(res.error, lang) || t("section.error", lang));
    await refresh();
  }

  async function saveDrink(drink: Drink | undefined, name: string, data: Record<string, unknown>) {
    let blockId = drink?.blockId ?? alcoholBlock?.id;
    // Блок «Алкоголь» есть у каждой тусовки (миграция 20261205210000_alcohol_block). Если его
    // всё же нет (база, обновлённая через db push), — создаём при первом добавлении.
    if (!blockId) {
      const created = await eventApi.addBlock(event!.id, "alcohol", t("blockTitle.alcohol", "ru"));
      if (!created.ok) {
        actions.setError(serverError(created.error, lang) || t("section.error", lang));
        return;
      }
      blockId = created.data.id;
    }
    if (await actions.save(blockId, drink?.id, name, data)) setDrinkSheet(null);
  }

  async function exportList() {
    const text = list
      .map((p) => [p.name, p.quantity, p.cost ? `${p.cost} ${currency}` : ""].filter(Boolean).join(" - "))
      .join("\n");
    if (!(await copyText(text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const range = weeks.length ? formatDateRange(weeks[0].start, weeks[weeks.length - 1].end, lang) : "";
  const nobody = t("section.nobody", lang).toLowerCase();

  return (
    <>
      <SectionHeader title={title} editing={editing} onDone={() => setEditing(false)} />
      {!anySheet && actions.error && <ErrorText>{actions.error}</ErrorText>}

      <BlockHeader label={[t("food.menu", lang), range].filter(Boolean).join(" · ")}>
        {editLink}
        {doneButton}
      </BlockHeader>
      {weeks.length === 0 ? (
        <EmptyCard>{t("food.noDates", lang)}</EmptyCard>
      ) : (
        <Card className="pb-1">
          <div className="grid grid-cols-[2.75rem_repeat(3,minmax(0,1fr))] sm:grid-cols-[4.75rem_repeat(3,minmax(0,1fr))] gap-x-3 sm:gap-x-4 px-4 sm:px-5 pt-3 pb-1 text-[12px] text-text-secondary">
            <span />
            {MEALS.map((m) => (
              <span key={m}>{mealLabel(m, lang)}</span>
            ))}
          </div>
          {weeks.map((week, w) => (
            <div key={week.start}>
              {weeks.length > 1 && (
                <div className="px-4 sm:px-5 pt-2 pb-1 text-[12px] font-semibold uppercase tracking-wide text-text-secondary">
                  {t("food.week", lang).replace("{n}", String(w + 1))} · {formatDateRange(week.start, week.end, lang)}
                </div>
              )}
              {week.days.map((day, i) => (
                <div
                  key={day.date}
                  className={`ml-4 sm:ml-5 pr-4 sm:pr-5 py-2.5 grid grid-cols-[2.75rem_repeat(3,minmax(0,1fr))] sm:grid-cols-[4.75rem_repeat(3,minmax(0,1fr))] gap-x-3 sm:gap-x-4 items-center ${
                    i > 0 ? "border-t border-border-light" : ""
                  }`}
                >
                  <span className="leading-tight">
                    <span className="block text-[17px] font-semibold text-text-primary tabular-nums">
                      {Number(day.date.slice(8))}
                    </span>
                    <span className="block text-[12px] text-text-secondary">{weekday(day.date, lang)}</span>
                  </span>
                  {MEALS.map((meal) => (
                    <MenuCell
                      key={meal}
                      day={day}
                      meal={meal}
                      editing={editing}
                      lang={lang}
                      onOpen={(dish) => {
                        actions.setError("");
                        setDishSheet({ day, meal, dish });
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          ))}
        </Card>
      )}

      <BlockHeader
        label={`${t("food.alcohol", lang)}${
          drinks.length
            ? ` · ${t("food.boughtOf", lang)
                .replace("{n}", String(drinks.filter((d) => d.bought).length))
                .replace("{total}", String(drinks.length))}`
            : ""
        }`}
      >
        {editLink}
        {editing && (
          <button
            type="button"
            onClick={() => {
              actions.setError("");
              setDrinkSheet({});
            }}
            className="text-accent font-semibold hover:opacity-70"
          >
            {t("section.add", lang)}
          </button>
        )}
        {doneButton}
      </BlockHeader>
      {drinks.length === 0 ? (
        <EmptyCard>{t("food.noAlcohol", lang)}</EmptyCard>
      ) : editing ? (
        <Card>
          <SortableList
            items={drinks}
            onReorder={(ids) => reorder(drinks, ids)}
            handleLabel={(d) => t("food.dragHandle", lang).replace("{name}", d.name)}
            renderRow={(d, handle, index) => (
              <EditableRow
                index={index}
                handle={handle}
                label={d.name}
                sub={drinkSummary(d, lang)}
                onOpen={() => {
                  actions.setError("");
                  setDrinkSheet({ drink: d });
                }}
                middle={<Price cost={d.cost} />}
                onDelete={() => actions.remove(d.blockId, d.id, d.name)}
                lang={lang}
              />
            )}
          />
        </Card>
      ) : (
        <Card>
          {drinks.map((d) => (
            <div
              key={d.id}
              className="ml-5 pr-5 py-[9px] border-t border-border-light first:border-t-0 flex flex-wrap items-center gap-x-4 gap-y-1.5"
            >
              <span className="min-w-0 flex-1 basis-[40%]">
                <span className="block text-[15px] text-text-primary break-words">{d.name}</span>
                {drinkSummary(d, lang) && (
                  <span className="block text-[13px] text-text-secondary break-words">{drinkSummary(d, lang)}</span>
                )}
              </span>
              <span className="ml-auto flex items-center gap-4">
                {/* Одна ширина у всех статусов — цены и «Пью» стоят ровно. */}
                <span className="flex justify-end sm:w-[6.5rem]">
                  <BuyStatus
                    row={d}
                    me={me}
                    lang={lang}
                    onTake={() => patchRow(d, { buyerUserId: me, buyerName: user.nickname })}
                    onBought={() => markBought(d)}
                  />
                </span>
                <Price cost={d.cost} />
                <Segmented
                  size="sm"
                  label={t("food.drinkLabel", lang).replace("{name}", d.name)}
                  value={d.drinks === null ? "" : d.drinks ? "yes" : "no"}
                  onChange={(v) => setDrink(d, v === "yes")}
                  options={[
                    { value: "yes", label: t("food.drink", lang) },
                    { value: "no", label: t("food.noDrink", lang) },
                  ]}
                />
              </span>
            </div>
          ))}
        </Card>
      )}

      <BlockHeader
        label={
          <>
            {t("food.shopping", lang)}
            {list.length > 0 &&
              ` · ${t("food.boughtOf", lang).replace("{n}", String(boughtCount)).replace("{total}", String(list.length))}`}
            {copied && <span className="ml-2 text-positive">{t("admin.copied", lang)}</span>}
          </>
        }
      >
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          disabled={!menuBlock?.items.length}
          title={!menuBlock?.items.length ? t("food.generateHint", lang) : undefined}
          className="h-8 px-3.5 rounded-full bg-accent text-white text-[13px] font-semibold whitespace-nowrap disabled:opacity-40"
        >
          {t("food.generate", lang)}
        </button>
        {editLink}
        {editing && foodBlock && (
          <>
            <button type="button" onClick={() => setImportOpen(true)} className="text-accent hover:opacity-70">
              {t("admin.import", lang)}
            </button>
            <button
              type="button"
              onClick={exportList}
              disabled={!list.length}
              className="text-accent hover:opacity-70 disabled:opacity-40"
            >
              {t("food.export", lang)}
            </button>
            <button
              type="button"
              onClick={() => {
                actions.setError("");
                setPurchaseSheet({});
              }}
              className="text-accent font-semibold hover:opacity-70"
            >
              {t("section.add", lang)}
            </button>
          </>
        )}
        {doneButton}
      </BlockHeader>

      {list.length === 0 ? (
        <EmptyCard>{t("food.emptyShopping", lang)}</EmptyCard>
      ) : (
        <Card>
          <div
            className={`hidden sm:grid px-5 pt-3 pb-1 text-[12px] text-text-secondary ${
              editing ? `${PURCHASE_EDIT_GRID} gap-x-3.5` : `${PURCHASE_GRID} gap-x-4`
            }`}
          >
            {editing && <span />}
            <span>{t("food.what", lang)}</span>
            <span>{t("food.whoBuys", lang)}</span>
            <span className="min-w-[3.5rem] text-right">{t("items.price", lang)}</span>
            {/* Невидимое «Удалить» держит ту же ширину, что у строк. */}
            <span className={editing ? "invisible text-[15px]" : ""}>{editing && t("section.delete", lang)}</span>
          </div>
          {editing ? (
            <SortableList
              items={list}
              onReorder={(ids) => reorder(list, ids)}
              handleLabel={(p) => t("food.dragHandle", lang).replace("{name}", p.name)}
              renderRow={(p, handle, index) => (
                <EditableRow
                  index={index}
                  handle={handle}
                  label={p.name}
                  sub={[p.quantity, p.notes, p.source].filter(Boolean).join(" · ")}
                  mobileSub={p.buyer || nobody}
                  onOpen={() => {
                    actions.setError("");
                    setPurchaseSheet({ purchase: p });
                  }}
                  middle={
                    <>
                      <span className="hidden sm:block min-w-0">
                        <Fade className="text-[15px] text-text-secondary">{p.buyer || nobody}</Fade>
                      </span>
                      <Price cost={p.cost} />
                    </>
                  }
                  wide
                  onDelete={() => actions.remove(p.blockId, p.id, p.name)}
                  lang={lang}
                />
              )}
            />
          ) : (
            list.map((p) => (
              <PurchaseRow
                key={p.id}
                purchase={p}
                me={me}
                lang={lang}
                onTake={() => patchRow(p, { buyerUserId: me, buyerName: user.nickname })}
                onBought={() => markBought(p)}
              />
            ))
          )}
        </Card>
      )}

      <DayShoppingBlock
        eventId={event.id}
        days={weeks.flatMap((w) => w.days.map((d) => d.date))}
        watch={JSON.stringify([
          menuBlock?.items.map((i) => [i.name, i.data]),
          datesBlock?.config,
          event.participants.map((p) => [p.attending, p.surveyResponses.find((r) => r.blockId === datesBlock?.id)?.response]),
        ])}
        lang={lang}
        done={doneButton}
      />

      {dishSheet && menuBlock && (
        <DishSheet
          key={dishSheet.dish?.id ?? `${dishSheet.day.index}:${dishSheet.meal}`}
          state={dishSheet}
          lang={lang}
          saving={actions.saving}
          error={actions.error}
          onClose={closeSheets}
          onSave={async (name, data) => {
            const merged = { ...(dishSheet.dish?.data ?? {}), ...data, dayIndex: dishSheet.day.index, meal: dishSheet.meal };
            if (await actions.save(menuBlock.id, dishSheet.dish?.id, name, compact(merged))) setDishSheet(null);
          }}
          onDelete={async () => {
            if (!dishSheet.dish) return;
            const res = await eventApi.deleteItem(event.id, menuBlock.id, dishSheet.dish.id);
            if (!res.ok) {
              actions.setError(serverError(res.error, lang) || t("section.error", lang));
              return;
            }
            await refresh();
            setDishSheet(null);
          }}
        />
      )}
      {drinkSheet && (
        <DrinkSheet
          key={drinkSheet.drink?.id ?? "new"}
          drink={drinkSheet.drink}
          participants={event.participants}
          lang={lang}
          saving={actions.saving}
          error={actions.error}
          onClose={closeSheets}
          onSave={(name, data) => saveDrink(drinkSheet.drink, name, data)}
        />
      )}
      {purchaseSheet && foodBlock && (
        <PurchaseSheet
          key={purchaseSheet.purchase?.id ?? "new"}
          purchase={purchaseSheet.purchase}
          participants={event.participants}
          lang={lang}
          saving={actions.saving}
          error={actions.error}
          onClose={closeSheets}
          onSave={async (name, data) => {
            const blockId = purchaseSheet.purchase?.blockId ?? foodBlock.id;
            if (await actions.save(blockId, purchaseSheet.purchase?.id, name, data)) setPurchaseSheet(null);
          }}
        />
      )}
      {importOpen && foodBlock && (
        <ImportSheet
          lang={lang}
          onClose={() => setImportOpen(false)}
          onImport={async (rows) => {
            for (const row of rows) await eventApi.addItem(event.id, foodBlock.id, row.name, row.data);
            await refresh();
            setImportOpen(false);
          }}
        />
      )}
      {pricing && (
        <PriceSheet
          name={pricing.name}
          lang={lang}
          saving={actions.saving}
          error={actions.error}
          onClose={() => {
            setPricing(null);
            actions.setError("");
          }}
          onSave={async (cost) => {
            const data = { ...pricing.data, bought: true, ...(cost !== undefined && { cost }) };
            if (await actions.save(pricing.blockId, pricing.id, pricing.name, data)) setPricing(null);
          }}
        />
      )}
      {aiOpen && (
        <AIShoppingListModal
          open
          onClose={() => setAiOpen(false)}
          eventId={event.id}
          foodBlockId={foodBlock?.id ?? null}
          onSaved={refresh}
        />
      )}
    </>
  );
}

// Колонки списка покупок на широком экране: что, кто, цена, статус (фиксированной ширины, чтобы
// колонка «Кто покупает» шла ровно) или «Удалить».
// Ширина колонки «Цена» одна во всех строках, поэтому «Кто покупает» не съезжает.
const PURCHASE_GRID = "sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_6.5rem_7.5rem]";
const PURCHASE_EDIT_GRID = "sm:grid-cols-[18px_minmax(0,2fr)_minmax(0,1fr)_6.5rem_auto]";

// Серая подпись блока слева и кнопки справа: «Меню · 6–26 июля      Изменить».
function BlockHeader({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <div className="mt-3 mx-5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <h3 className="text-[13px] font-medium text-text-secondary">{label}</h3>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-[15px]">{children}</div>
    </div>
  );
}

// «Список покупок на один день»: выбираешь день — продукты для блюд меню в этот день
// (src/lib/day-shopping.ts, /api/events/[id]/day-shopping). Только чтение.
function DayShoppingBlock({
  eventId,
  days,
  watch,
  lang,
  done,
}: {
  eventId: string;
  days: string[];
  watch: string; // меню, даты или кто едет поменялись — считаем заново
  lang: Lang;
  done: ReactNode;
}) {
  const [date, setDate] = useState("");
  const [result, setResult] = useState<DayShopping | null>(null);
  const [error, setError] = useState("");
  const picked = days.includes(date) ? date : "";

  useEffect(() => {
    if (!picked) return;
    let alive = true;
    fetch(`/api/events/${eventId}/day-shopping?date=${picked}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!alive) return;
        setResult(res.ok ? data : null);
        setError(res.ok ? "" : serverError(data.error, lang) || t("section.error", lang));
      })
      .catch(() => alive && setError(t("section.error", lang)));
    return () => {
      alive = false;
    };
  }, [eventId, picked, watch, lang]);

  const shown = result && result.date === picked ? result : null;
  const dayLabel = (d: string) => `${weekday(d, lang)}, ${formatDateRange(d, d, lang)}`;

  let body: ReactNode;
  if (!days.length) body = <EmptyCard>{t("food.noDates", lang)}</EmptyCard>;
  else if (!picked) body = <EmptyCard>{t("food.dayPick", lang)}</EmptyCard>;
  else if (error) body = <EmptyCard>{error}</EmptyCard>;
  else if (!shown) body = <EmptyCard>{t("food.dayLoading", lang)}</EmptyCard>;
  else if (!shown.dishes.length) body = <EmptyCard>{t("food.dayNoDishes", lang)}</EmptyCard>;
  else if (!shown.people) body = <EmptyCard>{t("food.dayNobody", lang)}</EmptyCard>;
  else
    body = (
      <>
        {shown.items.length > 0 ? (
          <Card>
            {shown.items.map((row) => (
              <div
                key={`${row.product}|${row.unit}|${row.text}`}
                className="ml-5 pr-5 py-2 border-t border-border-light first:border-t-0 flex items-center gap-4"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] text-text-primary break-words">{row.product}</span>
                  <span className="block text-[13px] text-text-secondary break-words">{row.dishes.join(", ")}</span>
                </span>
                <span className="text-[15px] text-text-primary tabular-nums whitespace-nowrap">
                  {formatDayAmount(row, lang)}
                </span>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyCard>{t("food.dayNoProducts", lang)}</EmptyCard>
        )}
        {shown.ai.length > 0 && (
          <p className="mt-2 mx-5 text-[13px] text-text-secondary">
            {t("food.dayAi", lang).replace("{dishes}", shown.ai.join(", "))}
          </p>
        )}
        {shown.missing.length > 0 && (
          <p className="mt-2 mx-5 text-[13px] text-text-secondary">
            {t("food.dayMissing", lang).replace("{dishes}", shown.missing.join(", "))}
          </p>
        )}
      </>
    );

  return (
    <>
      <BlockHeader
        label={[
          t("food.dayShopping", lang),
          shown && shown.dishes.length > 0 && shown.people > 0
            ? plural(shown.people, lang, ["человек", "человека", "человек"], ["person", "people"])
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        {days.length > 0 && (
          <PillSelect
            label={t("food.day", lang)}
            value={picked}
            onChange={setDate}
            options={[{ value: "", label: t("food.dayNone", lang) }, ...days.map((d) => ({ value: d, label: dayLabel(d) }))]}
          />
        )}
        {done}
      </BlockHeader>
      {body}
    </>
  );
}

function Price({ cost }: { cost: number }) {
  const fmt = useMoney();
  return (
    <span
      className={`min-w-[3.5rem] text-right text-[15px] tabular-nums ${cost ? "text-text-primary" : "text-text-tertiary"}`}
    >
      {cost ? fmt(cost) : "—"}
    </span>
  );
}

function drinkSummary(d: Drink, lang: Lang): string {
  return [d.quantity, d.source, d.buyer ? `${t("food.whoBuys", lang).toLowerCase()}: ${d.buyer}` : ""]
    .filter(Boolean)
    .join(" · ");
}

// Строка в режиме изменения: ☰, название (нажатие открывает правку), середина, «Удалить».
function EditableRow({
  index,
  handle,
  label,
  sub,
  mobileSub,
  middle,
  wide = false,
  onOpen,
  onDelete,
  lang,
}: {
  index: number;
  handle: ReactNode;
  label: string;
  sub: string;
  mobileSub?: string;
  middle: ReactNode;
  wide?: boolean;
  onOpen: () => void;
  onDelete: () => void;
  lang: Lang;
}) {
  return (
    <div
      className={`ml-5 pr-5 py-[9px] grid items-center gap-x-3.5 ${index > 0 ? "border-t border-border-light" : ""} ${
        wide
          ? `grid-cols-[18px_minmax(0,1fr)_auto_auto] ${PURCHASE_EDIT_GRID}`
          : "grid-cols-[18px_minmax(0,1fr)_auto_auto]"
      }`}
    >
      {handle}
      <button type="button" onClick={onOpen} className="min-w-0 text-left">
        {wide ? (
          <Fade className="text-[15px] text-text-primary">{label}</Fade>
        ) : (
          <span className="block text-[15px] text-text-primary break-words">{label}</span>
        )}
        {(sub || mobileSub) && (
          <span className="block text-[13px] text-text-secondary break-words">
            {sub}
            {mobileSub && (
              <span className="sm:hidden">
                {sub && " · "}
                {mobileSub}
              </span>
            )}
          </span>
        )}
      </button>
      {middle}
      <button type="button" onClick={onDelete} className="text-[15px] text-destructive hover:opacity-70">
        {t("section.delete", lang)}
      </button>
    </div>
  );
}

function MenuCell({
  day,
  meal,
  editing,
  lang,
  onOpen,
}: {
  day: MenuDay;
  meal: Meal;
  editing: boolean;
  lang: Lang;
  onOpen: (dish?: Dish) => void;
}) {
  const dishes = day.dishes[meal] ?? [];
  const available = day.meals.includes(meal);
  if (!dishes.length && !available) return <span className="text-[15px] text-text-tertiary">—</span>;
  if (!dishes.length)
    return (
      <span>
        <button
          type="button"
          onClick={() => onOpen()}
          className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent text-[12px] sm:text-[13px] font-semibold text-left"
        >
          + {t("food.setDish", lang)}
        </button>
      </span>
    );
  if (!editing)
    return (
      <span className="min-w-0 flex flex-col items-start">
        {dishes.map((d) => (
          <span key={d.id} title={d.notes || undefined} className="min-w-0 max-w-full">
            <Fade className="text-[13px] sm:text-[15px] text-text-primary">{d.name}</Fade>
          </span>
        ))}
      </span>
    );
  return (
    <span className="min-w-0 flex flex-col items-start gap-1">
      {dishes.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => onOpen(d)}
          title={t("food.dishSettings", lang)}
          className="min-w-0 max-w-full px-2.5 py-1 rounded-lg bg-surface text-left text-[13px] sm:text-[15px] text-text-primary hover:text-accent"
        >
          <Fade>{d.name}</Fade>
        </button>
      ))}
      <button type="button" onClick={() => onOpen()} className="text-[13px] text-accent">
        + {t("food.oneMore", lang)}
      </button>
    </span>
  );
}

function PurchaseRow({
  purchase: p,
  me,
  lang,
  onTake,
  onBought,
}: {
  purchase: Purchase;
  me: string;
  lang: Lang;
  onTake: () => void;
  onBought: () => void;
}) {
  const nobody = t("section.nobody", lang).toLowerCase();
  const status = <BuyStatus row={p} me={me} lang={lang} onTake={onTake} onBought={onBought} />;
  const sub = [p.quantity, p.notes, p.source].filter(Boolean).join(" · ");

  return (
    <div
      className={`ml-5 pr-5 py-2 border-t border-border-light [&:nth-child(2)]:border-t-0 grid grid-cols-[minmax(0,1fr)_auto_auto] ${PURCHASE_GRID} gap-x-4 items-center`}
    >
      <span className="min-w-0">
        <Fade className="text-[15px] text-text-primary">{p.name}</Fade>
        <span className="block text-[13px] text-text-secondary break-words">
          {sub}
          <span className="sm:hidden">
            {sub && " · "}
            {p.buyer || nobody}
          </span>
        </span>
      </span>
      <span className="hidden sm:block min-w-0">
        <Fade className={`text-[15px] ${p.buyer ? "text-text-secondary" : "text-text-tertiary"}`}>{p.buyer || nobody}</Fade>
      </span>
      <Price cost={p.cost} />
      <span className="justify-self-end">{status}</span>
    </div>
  );
}

function DishSheet({
  state,
  lang,
  saving,
  error,
  onClose,
  onSave,
  onDelete,
}: {
  state: DishSheetState;
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const { day, meal, dish } = state;
  const [name, setName] = useState(dish?.name ?? "");
  const [notes, setNotes] = useState(dish?.notes ?? "");
  const [localError, setLocalError] = useState("");
  // Блюда из справочника — нажатие подставляет название. По совпадению названия ИИ-список
  // покупок берёт нормы на человека.
  const directory = useDirectory<{ id: string; name: string }>("/api/dishes", true) ?? [];
  const picked = name.trim().toLowerCase();
  const when = `${new Intl.DateTimeFormat(locale(lang), {
    weekday: "short",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utc(day.date))} · ${mealLabel(meal, lang).toLowerCase()}`;

  return (
    <Sheet
      title={dish ? t("food.dishSettings", lang) : t("food.dish", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={dish ? t("section.save", lang) : t("section.add", lang)}
      onClose={onClose}
      onSave={() => {
        if (!name.trim()) {
          setLocalError(t("section.nameRequired", lang));
          return;
        }
        onSave(name.trim(), { notes: notes.trim() });
      }}
      saving={saving}
      error={localError || error}
    >
      <SheetGroup>
        <FieldRow label={t("food.when", lang)}>
          <span className="text-[15px] text-text-secondary text-right">{when}</span>
        </FieldRow>
        <TextField label={t("food.dish", lang)} value={name} onChange={setName} placeholder={t("food.dishPlaceholder", lang)} autoFocus={!dish} />
      </SheetGroup>
      {directory.length > 0 && (
        <SheetGroup label={t("food.fromDishes", lang)}>
          <SheetRow className="py-3">
            <div role="group" aria-label={t("food.fromDishes", lang)} className="flex flex-wrap gap-2">
              {directory.map((d) => {
                const active = d.name.trim().toLowerCase() === picked;
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setName(d.name);
                      setLocalError("");
                    }}
                    className={`h-8 px-3 rounded-full text-[14px] transition-colors ${
                      active ? "bg-accent text-white" : "bg-surface text-text-primary hover:bg-border-light"
                    }`}
                  >
                    {d.name}
                  </button>
                );
              })}
            </div>
          </SheetRow>
        </SheetGroup>
      )}
      <SheetGroup>
        <TextField label={t("transport.notes", lang)} value={notes} onChange={setNotes} placeholder={t("food.dishNotesHint", lang)} />
      </SheetGroup>
      {dish && (
        <SheetGroup>
          <SheetRow className="py-0">
            <button type="button" onClick={onDelete} className="w-full h-11 text-[15px] text-destructive">
              {t("food.deleteDish", lang)}
            </button>
          </SheetRow>
        </SheetGroup>
      )}
    </Sheet>
  );
}

const numberInput =
  "w-[76px] h-8 px-2.5 rounded-lg bg-surface text-right text-[15px] text-text-primary placeholder:text-text-tertiary outline-none tabular-nums";

// Количество: число и единица справа. Старое количество текстом, которое не удалось разобрать,
// сохраняется как было, пока не введут число.
function QuantityField<U extends string>({
  label,
  value,
  onChange,
  unit,
  onUnit,
  units,
  legacy,
  lang,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit: U;
  onUnit: (u: U) => void;
  units: { value: U; label: string }[];
  legacy: string;
  lang: Lang;
}) {
  return (
    <>
      <FieldRow label={label}>
        <span className="ml-auto flex items-center gap-2">
          <input
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            inputMode="decimal"
            placeholder="0"
            className={numberInput}
          />
          <Segmented size="sm" label={`${label}: ${units.map((u) => u.label).join(" / ")}`} value={unit} onChange={onUnit} options={units} />
        </span>
      </FieldRow>
      {legacy && !value.trim() && (
        <SheetRow className="py-2 text-[13px] text-text-secondary">
          {t("food.oldQuantity", lang).replace("{text}", legacy)}
        </SheetRow>
      )}
    </>
  );
}

// Начальное значение поля количества: число из данных или из старого текста.
function initialQuantity<U extends string>(
  data: Record<string, unknown>,
  units: readonly U[],
  parse: (text: string) => { quantity: number; unit?: U } | null,
  fallbackUnit: U,
  lang: Lang
): { text: string; unit: U; legacy: string } {
  const savedUnit = units.includes(data.unit as U) ? (data.unit as U) : undefined;
  if (typeof data.quantity === "number" && Number.isFinite(data.quantity))
    return { text: formatNumber(data.quantity, lang), unit: savedUnit ?? fallbackUnit, legacy: "" };
  const legacy = str(data.quantity).trim();
  const parsed = legacy ? parse(legacy) : null;
  if (parsed) return { text: formatNumber(parsed.quantity, lang), unit: parsed.unit ?? savedUnit ?? fallbackUnit, legacy: "" };
  return { text: "", unit: savedUnit ?? fallbackUnit, legacy };
}

function quantityData(text: string, unit: string, legacy: string) {
  const quantity = parseNumber(text);
  if (quantity !== undefined) return { quantity, unit };
  return { quantity: legacy || undefined, unit: undefined };
}

function DrinkSheet({
  drink,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  drink?: Drink;
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const currency = useCurrency();
  const initial = drink?.data ?? {};
  const start = initialQuantity<AlcoholUnit>(
    initial,
    ["bottle", "liter"],
    (text) => (parseNumber(text) !== undefined ? { quantity: parseNumber(text)! } : null),
    "bottle",
    lang
  );
  const [name, setName] = useState(drink?.name ?? "");
  const [quantity, setQuantity] = useState(start.text);
  const [unit, setUnit] = useState<AlcoholUnit>(start.unit);
  const [volume, setVolume] = useState(typeof initial.volumeL === "number" ? formatNumber(initial.volumeL, lang) : "");
  const [source, setSource] = useState(str(initial.source));
  const [cost, setCost] = useState(numText(initial.cost));
  const [buyer, setBuyer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [bought, setBought] = useState(isBought(initial));
  const [localError, setLocalError] = useState("");
  const volumeLabel = t("food.bottleVolume", lang);

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    const data = withPayer(
      {
        ...initial,
        ...quantityData(quantity, unit, start.legacy),
        volumeL: unit === "bottle" ? parseNumber(volume) : undefined,
        source: source.trim(),
        cost: toNumber(cost),
        // У новой позиции отметки нет: вписанная цена — «куплено» (isBought).
        bought: drink ? bought : undefined,
      },
      participants,
      buyer,
      "buyerUserId",
      "buyerName",
      initial
    );
    onSave(name.trim(), compact(data));
  }

  return (
    <Sheet
      title={drink ? name || drink.name : t("food.newAlcohol", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={drink ? t("section.save", lang) : t("section.add", lang)}
      onClose={onClose}
      onSave={save}
      saving={saving}
      error={localError || error}
    >
      <SheetGroup>
        <TextField label={t("transport.name", lang)} value={name} onChange={setName} placeholder={t("food.alcoholPlaceholder", lang)} autoFocus={!drink} />
        <QuantityField<AlcoholUnit>
          label={t("items.quantity", lang)}
          value={quantity}
          onChange={setQuantity}
          unit={unit}
          onUnit={setUnit}
          units={[
            { value: "bottle", label: t("food.bottles", lang) },
            { value: "liter", label: unitLabel("liter", lang) },
          ]}
          legacy={start.legacy}
          lang={lang}
        />
        {unit === "bottle" && (
          <FieldRow label={volumeLabel}>
            <span className="ml-auto flex items-center gap-2">
              <input
                aria-label={volumeLabel}
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
                inputMode="decimal"
                placeholder="0,5"
                className={numberInput}
              />
              <span className="text-[15px] text-text-secondary">{unitLabel("liter", lang)}</span>
            </span>
          </FieldRow>
        )}
        <TextField label={t("food.where", lang)} value={source} onChange={setSource} placeholder={t("food.wherePlaceholder", lang)} />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("items.price", lang)} type="number" value={cost} onChange={setCost} placeholder={t("food.optional", lang)} suffix={currency} />
        <PersonField label={t("food.whoBuys", lang)} value={buyer} onChange={setBuyer} participants={participants} emptyLabel={t("section.nobody", lang).toLowerCase()} />
        {drink && (
          <ToggleField label={t("food.alreadyBought", lang)} checked={bought} onChange={setBought} />
        )}
      </SheetGroup>
    </Sheet>
  );
}

function PurchaseSheet({
  purchase,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  purchase?: Purchase;
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const currency = useCurrency();
  const initial = purchase?.data ?? {};
  // Старое «6» без единицы, скорее всего, штуки.
  const start = initialQuantity<PurchaseUnit>(
    initial,
    ["kg", "g", "pcs"],
    (text) => {
      const parsed = parsePurchaseQuantity(text);
      return parsed && { quantity: parsed.quantity, unit: parsed.unit ?? "pcs" };
    },
    "kg",
    lang
  );
  const [name, setName] = useState(purchase?.name ?? "");
  const [quantity, setQuantity] = useState(start.text);
  const [unit, setUnit] = useState<PurchaseUnit>(start.unit);
  const [source, setSource] = useState(str(initial.source));
  const [cost, setCost] = useState(numText(initial.cost));
  const [buyer, setBuyer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [bought, setBought] = useState(isBought(initial));
  const [notes, setNotes] = useState(str(initial.notes));
  const [localError, setLocalError] = useState("");

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    const data = withPayer(
      {
        ...initial,
        ...quantityData(quantity, unit, start.legacy),
        source: source.trim(),
        notes: notes.trim(),
        cost: toNumber(cost),
        // У новой позиции отметки нет: вписанная цена — «куплено» (isBought).
        bought: purchase ? bought : undefined,
      },
      participants,
      buyer,
      "buyerUserId",
      "buyerName",
      initial
    );
    onSave(name.trim(), compact(data));
  }

  return (
    <Sheet
      title={purchase ? name || purchase.name : t("food.newPurchase", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={purchase ? t("section.save", lang) : t("section.add", lang)}
      onClose={onClose}
      onSave={save}
      saving={saving}
      error={localError || error}
    >
      <SheetGroup>
        <TextField label={t("transport.name", lang)} value={name} onChange={setName} placeholder={t("food.namePlaceholder", lang)} autoFocus={!purchase} />
        <QuantityField<PurchaseUnit>
          label={t("items.quantity", lang)}
          value={quantity}
          onChange={setQuantity}
          unit={unit}
          onUnit={setUnit}
          units={(["kg", "g", "pcs"] as const).map((u) => ({ value: u, label: unitLabel(u, lang) }))}
          legacy={start.legacy}
          lang={lang}
        />
        <TextField label={t("food.where", lang)} value={source} onChange={setSource} placeholder={t("food.wherePlaceholder", lang)} />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("items.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} />
        <PersonField
          label={t("items.whoBought", lang)}
          value={buyer}
          onChange={setBuyer}
          participants={participants}
          emptyLabel={t("section.nobody", lang).toLowerCase()}
        />
        {purchase && (
          <ToggleField label={t("food.alreadyBought", lang)} checked={bought} onChange={setBought} />
        )}
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("transport.notes", lang)} value={notes} onChange={setNotes} placeholder={t("food.notesHint", lang)} />
      </SheetGroup>
    </Sheet>
  );
}

// «Мясо - 4 кг - 55.90»: название, количество, цена.
function parseImport(text: string): { name: string; data: Record<string, unknown> }[] {
  return text
    .split("\n")
    .map((line) => line.split(" - ").map((p) => p.trim()))
    .filter((parts) => parts[0])
    .map(([name, quantity, price]) => {
      const cost = price ? parseFloat(price.replace(",", ".")) : NaN;
      return { name, data: compact({ ...purchaseQuantityData(quantity), cost: Number.isFinite(cost) ? cost : undefined }) };
    });
}

function ImportSheet({
  lang,
  onClose,
  onImport,
}: {
  lang: Lang;
  onClose: () => void;
  onImport: (rows: { name: string; data: Record<string, unknown> }[]) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const rows = parseImport(text);
  return (
    <Sheet
      title={t("admin.importTitle", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={t("admin.importBtn", lang)}
      onClose={onClose}
      onSave={async () => {
        if (!rows.length || saving) return;
        setSaving(true);
        await onImport(rows);
        setSaving(false);
      }}
      saving={saving}
    >
      <SheetGroup label={t("food.importHint", lang)}>
        <TextAreaField label={t("admin.importTitle", lang)} value={text} onChange={setText} rows={8} autoFocus placeholder={t("food.importExample", lang)} />
      </SheetGroup>
    </Sheet>
  );
}
