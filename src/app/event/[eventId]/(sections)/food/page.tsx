"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useEventDetails } from "@/components/event/EventContext";
import { Card, EditRow, EmptyCard, ErrorText, GroupLabel, SectionHeader } from "@/components/event/Section";
import { FieldRow, PersonField, TextAreaField, TextField, ToggleField } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { AIShoppingListModal } from "@/components/event/AIShoppingListModal";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { t, useLang, serverError } from "@/lib/i18n";
import { Meal } from "@/lib/blocks";
import { mealLabel } from "@/components/MenuBlock";
import { formatAmount, formatDateRange } from "@/lib/overview";
import { buildMenu, Dish, MEALS, MenuDay, Purchase, purchases } from "@/lib/food";
import { eventApi } from "@/lib/event-api";
import { copyText } from "@/lib/clipboard";
import { compact, numText, payerId, str, toNumber, withPayer } from "@/lib/items";

type Lang = "ru" | "en";

const locale = (lang: Lang) => (lang === "ru" ? "ru-RU" : "en-GB");
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const weekday = (date: string, lang: Lang) => {
  const w = new Intl.DateTimeFormat(locale(lang), { weekday: "short", timeZone: "UTC" }).format(utc(date));
  return w.charAt(0).toUpperCase() + w.slice(1);
};

type DishSheetState = { day: MenuDay; meal: Meal; dish?: Dish };

export default function FoodPage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const { event, refresh } = useEventDetails();
  const [editing, setEditing] = useState(false);
  const [dishSheet, setDishSheet] = useState<DishSheetState | null>(null);
  const [purchaseSheet, setPurchaseSheet] = useState<{ purchase?: Purchase } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const actions = useItemActions();
  const title = t("section.food", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const me = user.userId;
  const menuBlock = event.blocks.find((b) => b.type === "menu");
  const foodBlock = event.blocks.find((b) => b.type === "food");
  const weeks = buildMenu(event);
  const list = purchases(event);
  const boughtCount = list.filter((p) => p.bought).length;
  const closeSheets = () => {
    setDishSheet(null);
    setPurchaseSheet(null);
    actions.setError("");
  };
  const anySheet = dishSheet || purchaseSheet || importOpen;

  async function patchPurchase(p: Purchase, changes: Record<string, unknown>) {
    await actions.run(() => eventApi.updateItem(event!.id, p.blockId, p.id, p.name, compact({ ...p.data, ...changes })));
  }

  async function exportList() {
    const text = list
      .map((p) => [p.name, p.quantity, p.cost ? String(p.cost) : ""].filter(Boolean).join(" - "))
      .join("\n");
    if (!(await copyText(text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const range = weeks.length ? formatDateRange(weeks[0].start, weeks[weeks.length - 1].end, lang) : "";

  return (
    <>
      {editing ? (
        <SectionHeader
          title={title}
          editing
          onAdd={foodBlock ? () => setPurchaseSheet({}) : undefined}
          onDone={() => setEditing(false)}
        />
      ) : (
        <SectionHeader title={title} onEdit={() => setEditing(true)} />
      )}
      {!anySheet && actions.error && <ErrorText>{actions.error}</ErrorText>}

      <GroupLabel>{[t("food.menu", lang), range].filter(Boolean).join(" · ")}</GroupLabel>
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

      <div className="mt-4 mx-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="text-[13px] text-text-secondary">
          {t("food.shopping", lang)}
          {list.length > 0 && ` · ${t("food.boughtOf", lang).replace("{n}", String(boughtCount)).replace("{total}", String(list.length))}`}
          {copied && <span className="ml-2 text-positive">{t("admin.copied", lang)}</span>}
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            disabled={!menuBlock?.items.length}
            title={!menuBlock?.items.length ? t("food.generateHint", lang) : undefined}
            className="px-3.5 py-1 rounded-full bg-accent text-white text-[13px] font-semibold disabled:opacity-40"
          >
            {t("food.generate", lang)}
          </button>
          {foodBlock && (
            <>
              <button type="button" onClick={() => setImportOpen(true)} className="text-accent">
                {t("admin.import", lang)}
              </button>
              <button type="button" onClick={exportList} disabled={!list.length} className="text-accent disabled:opacity-40">
                {t("food.export", lang)}
              </button>
              <button type="button" onClick={() => setPurchaseSheet({})} className="text-accent font-semibold">
                {t("section.add", lang)}
              </button>
            </>
          )}
        </span>
      </div>

      {list.length === 0 ? (
        <EmptyCard>{t("food.emptyShopping", lang)}</EmptyCard>
      ) : editing ? (
        <Card className="mt-2">
          {list.map((p) => (
            <EditRow
              key={p.id}
              label={p.name}
              sub={purchaseSummary(p, lang)}
              onEdit={() => {
                actions.setError("");
                setPurchaseSheet({ purchase: p });
              }}
              onDelete={() => actions.remove(p.blockId, p.id, p.name)}
            />
          ))}
        </Card>
      ) : (
        <Card>
          <div className="hidden sm:grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] gap-x-4 px-5 pt-3 pb-1 text-[12px] text-text-secondary">
            <span>{t("food.what", lang)}</span>
            <span>{t("food.whoBuys", lang)}</span>
            <span />
          </div>
          {list.map((p) => (
            <PurchaseRow
              key={p.id}
              purchase={p}
              me={me}
              lang={lang}
              onOpen={() => {
                actions.setError("");
                setPurchaseSheet({ purchase: p });
              }}
              onTake={() => patchPurchase(p, { buyerUserId: me, buyerName: user.nickname })}
              onBought={() => patchPurchase(p, { bought: true })}
            />
          ))}
        </Card>
      )}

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
          canDelete={!!dishSheet.dish && (event.createdBy === me || dishSheet.dish.data.suggestedByUserId === me)}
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
  return (
    <span className="min-w-0 flex flex-col items-start">
      {dishes.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => onOpen(d)}
          title={d.notes || undefined}
          className="max-w-full text-left text-[13px] sm:text-[15px] text-text-primary break-words hover:text-accent"
        >
          {d.name}
        </button>
      ))}
      {editing && (
        <button type="button" onClick={() => onOpen()} className="text-[13px] text-accent">
          + {t("food.oneMore", lang)}
        </button>
      )}
    </span>
  );
}

function purchaseSummary(p: Purchase, lang: Lang): string {
  return [
    p.quantity,
    p.source,
    p.notes,
    p.cost ? formatAmount(p.cost) : "",
    p.buyer ? `${t("items.boughtBy", lang)} ${p.buyer}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function PurchaseRow({
  purchase: p,
  me,
  lang,
  onOpen,
  onTake,
  onBought,
}: {
  purchase: Purchase;
  me: string;
  lang: Lang;
  onOpen: () => void;
  onTake: () => void;
  onBought: () => void;
}) {
  const pill = "px-3.5 py-1 rounded-full bg-accent-soft text-accent text-[13px] font-semibold";
  let status;
  if (p.bought) status = <span className="text-[13px] font-semibold text-positive">✓ {t("food.bought", lang)}</span>;
  else if (!p.buyer)
    status = (
      <button type="button" onClick={onTake} className={pill}>
        {t("food.take", lang)}
      </button>
    );
  else if (p.buyerId === me)
    status = (
      <button type="button" onClick={onBought} className={pill}>
        {t("food.markBought", lang)}
      </button>
    );
  else status = <span className="text-[13px] font-semibold text-notice">{t("food.notBought", lang)}</span>;
  const sub = [p.quantity, p.notes, p.source].filter(Boolean).join(" · ");

  return (
    <div className="ml-5 pr-5 py-2 border-t border-border-light [&:nth-child(2)]:border-t-0 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] gap-x-4 items-center">
      <button type="button" onClick={onOpen} className="min-w-0 text-left">
        <span className="block text-[15px] text-text-primary break-words">{p.name}</span>
        <span className="block text-[13px] text-text-secondary break-words">
          {sub}
          <span className="sm:hidden">
            {sub && " · "}
            {p.buyer || t("section.nobody", lang).toLowerCase()}
          </span>
        </span>
      </button>
      <span className="hidden sm:block text-[15px] text-text-secondary truncate">
        {p.buyer || t("section.nobody", lang).toLowerCase()}
      </span>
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
  canDelete,
  onDelete,
}: {
  state: DishSheetState;
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const { day, meal, dish } = state;
  const [name, setName] = useState(dish?.name ?? "");
  const [notes, setNotes] = useState(dish?.notes ?? "");
  const [localError, setLocalError] = useState("");
  const when = `${new Intl.DateTimeFormat(locale(lang), {
    weekday: "short",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utc(day.date))} · ${mealLabel(meal, lang).toLowerCase()}`;

  return (
    <Sheet
      title={t("food.dish", lang)}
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
      <SheetGroup>
        <TextField label={t("transport.notes", lang)} value={notes} onChange={setNotes} placeholder={t("food.dishNotesHint", lang)} />
      </SheetGroup>
      {dish && canDelete && (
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
  const initial = purchase?.data ?? {};
  const [name, setName] = useState(purchase?.name ?? "");
  const [quantity, setQuantity] = useState(str(initial.quantity) || numText(initial.quantity));
  const [source, setSource] = useState(str(initial.source));
  const [cost, setCost] = useState(numText(initial.cost));
  const [buyer, setBuyer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [bought, setBought] = useState(initial.bought === true);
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
        quantity: quantity.trim(),
        source: source.trim(),
        notes: notes.trim(),
        cost: toNumber(cost),
        bought: bought || undefined,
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
        <TextField label={t("items.quantity", lang)} value={quantity} onChange={setQuantity} placeholder={t("food.quantityPlaceholder", lang)} />
        <TextField label={t("food.where", lang)} value={source} onChange={setSource} placeholder={t("food.wherePlaceholder", lang)} />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("items.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" />
        <PersonField
          label={t("items.whoBought", lang)}
          value={buyer}
          onChange={setBuyer}
          participants={participants}
          emptyLabel={t("section.nobody", lang).toLowerCase()}
        />
        <ToggleField label={t("food.alreadyBought", lang)} checked={bought || !!toNumber(cost)} onChange={setBought} />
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
      return { name, data: compact({ quantity, cost: Number.isFinite(cost) ? cost : undefined }) };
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
