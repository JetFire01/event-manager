"use client";

import { ReactNode, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useEventDetails, useMoney, useCurrency } from "@/components/event/EventContext";
import { Card, EditRow, EmptyCard, ErrorText, Group, GroupLabel, SectionHeader } from "@/components/event/Section";
import { PersonField, TextField, ToggleField, FieldRow } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { BuyStatus } from "@/components/event/BuyStatus";
import { PriceSheet } from "@/components/event/PriceSheet";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { Fade } from "@/components/ui/Fade";
import { t, useLang } from "@/lib/i18n";
import { byCategory, Gear, gearList } from "@/lib/gear";
import { eventApi } from "@/lib/event-api";
import { compact, isBought, num, numText, payerId, str, toNumber, withPayer } from "@/lib/items";

type Lang = "ru" | "en";

export default function ItemsPage() {
  const fmt = useMoney();
  const { lang } = useLang();
  const { user } = useAuth();
  const { event } = useEventDetails();
  const [editing, setEditing] = useState(false);
  const [scope, setScope] = useState<"mine" | "all">("all");
  const [sheet, setSheet] = useState<{ gear?: Gear } | null>(null);
  const [pricing, setPricing] = useState<Gear | null>(null);
  const [info, setInfo] = useState<Gear | null>(null);
  const actions = useItemActions();
  const title = t("section.items", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "equipment");
  const all = gearList(event);
  const categories = [...new Set(all.map((g) => g.category).filter(Boolean))];
  const categoryLabel = (c: string) => c || t("items.other", lang);

  if (editing) {
    return (
      <>
        <SectionHeader title={title} editing onAdd={block ? () => setSheet({}) : undefined} onDone={() => setEditing(false)} />
        {!sheet && actions.error && <ErrorText>{actions.error}</ErrorText>}
        {byCategory(all).map((group) => (
          <Group key={group.category} label={categoryLabel(group.category)}>
            {group.items.map((g) => (
              <EditRow
                key={g.id}
                label={g.name}
                sub={editSummary(g, lang, fmt)}
                onEdit={() => {
                  actions.setError("");
                  setSheet({ gear: g });
                }}
                onDelete={() => actions.remove(g.blockId, g.id, g.name)}
              />
            ))}
          </Group>
        ))}
        {all.length === 0 && <EmptyCard>{t("items.empty", lang)}</EmptyCard>}
        {sheet && block && (
          <GearSheet
            key={sheet.gear?.id ?? "new"}
            gear={sheet.gear}
            categories={categories}
            participants={event.participants}
            lang={lang}
            saving={actions.saving}
            error={actions.error}
            onClose={() => {
              setSheet(null);
              actions.setError("");
            }}
            onSave={async (name, data) => {
              if (await actions.save(sheet.gear?.blockId ?? block.id, sheet.gear?.id, name, data)) setSheet(null);
            }}
          />
        )}
      </>
    );
  }

  const me = user.userId;
  const shown =
    scope === "mine"
      ? all.filter((g) => g.bringers.some((b) => b.userId === me) || g.buyerId === me || (g.forEveryone && !g.buy))
      : all;

  // «Куплю» / «Купил» у вещи «купить».
  async function patchGear(g: Gear, changes: Record<string, unknown>) {
    await actions.run(() => eventApi.updateItem(event!.id, g.blockId, g.id, g.name, { ...g.data, ...changes }));
  }

  // «Купил» у вещи без цены сначала спрашивает цену, как кружок в «Моих вещах».
  function markBought(g: Gear) {
    if (num(g.data.cost) > 0) return patchGear(g, { bought: true });
    actions.setError("");
    setPricing(g);
  }

  async function setCount(g: Gear, count: number) {
    const mine = g.bringers.find((b) => b.userId === me);
    await actions.run(() =>
      count <= 0 && mine
        ? eventApi.unclaim(event!.id, mine.claimId)
        : eventApi.claim(event!.id, g.id, "bring", { count })
    );
  }

  return (
    <>
      <SectionHeader
        title={title}
        onEdit={() => setEditing(true)}
        aside={
          <Segmented
            size="sm"
            label={t("items.scope", lang)}
            value={scope}
            onChange={setScope}
            options={[
              { value: "mine", label: t("items.mine", lang) },
              { value: "all", label: t("items.all", lang) },
            ]}
          />
        }
      />
      {!pricing && actions.error && <ErrorText>{actions.error}</ErrorText>}
      {byCategory(shown).map((group) => (
        <div key={group.category}>
          <GroupLabel>{categoryLabel(group.category)}</GroupLabel>
          <Card>
            <div className={`hidden sm:grid ${GEAR_GRID} gap-x-4 px-5 pt-3 pb-1 text-[12px] text-text-secondary`}>
              <span>{t("items.thing", lang)}</span>
              <span>{t("items.have", lang)}</span>
              <span>{t("items.who", lang)}</span>
              <span />
            </div>
            {group.items.map((g) => (
              <GearRow
                key={g.id}
                gear={g}
                me={me}
                lang={lang}
                onCount={(n) => setCount(g, n)}
                onTake={() => patchGear(g, { buyerUserId: me, buyerName: user.nickname })}
                onBought={() => markBought(g)}
                onOpen={() => setInfo(g)}
              />
            ))}
          </Card>
        </div>
      ))}
      {shown.length === 0 && (
        <EmptyCard>{scope === "mine" ? t("items.emptyMine", lang) : t("items.empty", lang)}</EmptyCard>
      )}
      {info && (
        <GearInfo
          gear={all.find((g) => g.id === info.id) ?? info}
          lang={lang}
          fmt={fmt}
          categoryLabel={categoryLabel}
          onClose={() => setInfo(null)}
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
    </>
  );
}

function whoText(g: Gear, lang: Lang): string {
  if (g.forEveryone && !g.buy) return t("items.eachOwn", lang);
  const counts = g.needed > 1 && (g.have < g.needed || g.bringers.some((b) => b.count > 1));
  const names = g.bringers.map((b) => (counts ? `${b.nickname} — ${b.count}` : b.nickname));
  if (g.buy && g.buyer) names.push(`${t(g.bought ? "items.boughtBy" : "items.buyingBy", lang)} ${g.buyer}`);
  return names.join(", ") || g.notes || "—";
}

function GearRow({
  gear: g,
  me,
  lang,
  onCount,
  onTake,
  onBought,
  onOpen,
}: {
  gear: Gear;
  me: string;
  lang: Lang;
  onCount: (n: number) => void;
  onTake: () => void;
  onBought: () => void;
  onOpen: () => void;
}) {
  const mine = g.bringers.find((b) => b.userId === me);
  const done = g.have >= g.needed;
  const each = g.forEveryone && !g.buy;
  let action;
  if (each) action = null;
  // Вещь «купить»: как покупки в «Еде и покупках» — «Куплю», «Купил», «✓ куплено».
  else if (g.buy && !mine) action = <BuyStatus row={g} me={me} lang={lang} onTake={onTake} onBought={onBought} />;
  else if (mine)
    action = (
      <span className="inline-flex items-center rounded-full bg-accent-soft text-accent text-[13px] font-semibold">
        <button type="button" aria-label={t("items.less", lang)} onClick={() => onCount(mine.count - 1)} className="px-2.5 py-1">
          −
        </button>
        <span className="tabular-nums">
          {t("items.taking", lang)} {mine.count}
        </span>
        <button
          type="button"
          aria-label={t("items.more", lang)}
          disabled={done}
          onClick={() => onCount(mine.count + 1)}
          className="px-2.5 py-1 disabled:opacity-30"
        >
          +
        </button>
      </span>
    );
  else if (!done)
    action = (
      <button
        type="button"
        onClick={() => onCount(1)}
        className="px-3.5 py-1 rounded-full bg-accent-soft text-accent text-[13px] font-semibold"
      >
        {t("items.take", lang)}
      </button>
    );
  else action = <span className="text-[13px] font-semibold text-positive">✓ {t("items.got", lang)}</span>;

  return (
    // Нажатие на строку (кроме кнопок) открывает «Информацию» — там всё, что не поместилось.
    <div
      onClick={(e) => {
        if (!(e.target as Element).closest("button")) onOpen();
      }}
      className={`ml-5 pr-5 py-2.5 border-t border-border-light [&:nth-child(2)]:border-t-0 grid grid-cols-[minmax(0,1fr)_auto] ${GEAR_GRID} gap-x-4 items-center cursor-pointer`}
    >
      <Fade className="text-[15px] text-text-primary" title={g.name}>
        {g.name}
        {g.buy && <span className="ml-1.5 text-[12px] text-text-secondary">· {t("items.toBuy", lang)}</span>}
      </Fade>
      <span
        className={`hidden sm:block text-[15px] tabular-nums ${!each && !done ? "text-notice" : "text-text-secondary"}`}
      >
        {each ? "—" : `${g.have} ${t("items.of", lang)} ${g.needed}`}
      </span>
      <span className="hidden sm:block min-w-0">
        <Fade className="text-[15px] text-text-secondary">{whoText(g, lang)}</Fade>
      </span>
      <span className="row-span-2 sm:row-span-1 justify-self-end">{action}</span>
      <Fade className="sm:hidden text-[13px] text-text-secondary">
        {!each && (
          <span className={done ? "" : "text-notice"}>{`${g.have} ${t("items.of", lang)} ${g.needed} · `}</span>
        )}
        {whoText(g, lang)}
      </Fade>
    </div>
  );
}

// Ширина колонки кнопок одна во всех строках, поэтому «Есть» и «Кто везёт» не съезжают.
const GEAR_GRID = "sm:grid-cols-[minmax(0,1.6fr)_5.5rem_minmax(0,2fr)_8.5rem]";

// Окно «Информация»: всё о вещи, только чтение.
function GearInfo({
  gear: g,
  lang,
  fmt,
  categoryLabel,
  onClose,
}: {
  gear: Gear;
  lang: Lang;
  fmt: (n: number) => string;
  categoryLabel: (c: string) => string;
  onClose: () => void;
}) {
  const each = g.forEveryone && !g.buy;
  const quantity = str(g.data.quantity).trim();
  const cost = num(g.data.cost);
  const nobody = t("section.nobody", lang).toLowerCase();
  const row = (label: string, value: ReactNode) => (
    <SheetRow className="py-2.5 flex items-start justify-between gap-4">
      <span className="flex-none text-[15px] text-text-primary">{label}</span>
      <span className="min-w-0 text-right text-[15px] text-text-secondary break-words">{value}</span>
    </SheetRow>
  );
  return (
    <Sheet title={t("items.info", lang)} cancelLabel={t("section.close", lang)} onClose={onClose}>
      <SheetGroup>
        {row(t("transport.name", lang), g.name)}
        {row(t("transport.type", lang), t(g.buy ? "items.buy" : "items.bringOwn", lang))}
        {row(t("items.category", lang), categoryLabel(g.category))}
        {quantity && row(t("items.quantity", lang), quantity)}
        {g.forEveryone && row(t("admin.forEveryone", lang), t("items.yes", lang))}
      </SheetGroup>
      <SheetGroup>
        {row(t("items.have", lang), each ? t("items.eachOwn", lang) : `${g.have} ${t("items.of", lang)} ${g.needed}`)}
        {!each &&
          row(
            t("items.who", lang),
            g.bringers.length ? (
              <>
                {g.bringers.map((b) => (
                  <span key={b.claimId} className="block">
                    {g.needed > 1 ? `${b.nickname} — ${b.count}` : b.nickname}
                  </span>
                ))}
              </>
            ) : (
              "—"
            )
          )}
        {g.buy && row(t("food.whoBuys", lang), g.buyer || nobody)}
        {g.buy && row(t("food.alreadyBought", lang), t(g.bought ? "items.yes" : "items.no", lang))}
        {cost > 0 && row(t("items.price", lang), fmt(cost))}
      </SheetGroup>
      {g.notes && <SheetGroup>{row(t("transport.notes", lang), g.notes)}</SheetGroup>}
    </Sheet>
  );
}

function editSummary(g: Gear, lang: Lang, fmt: (n: number) => string): string {
  const parts = [`${t("items.need", lang)} ${str(g.data.quantity) || g.needed}`];
  if (g.buy) {
    const cost = num(g.data.cost);
    parts.push(
      [
        t("items.toBuy", lang),
        cost ? fmt(cost) : "",
        g.buyer ? `${t(g.bought ? "items.boughtBy" : "items.buyingBy", lang)} ${g.buyer}` : "",
      ]
        .filter(Boolean)
        .join(", ")
    );
  } else {
    parts.push(g.forEveryone ? t("items.eachOwn", lang) : t("items.own", lang));
  }
  if (g.notes) parts.push(g.notes);
  return parts.join(" · ");
}

function GearSheet({
  gear,
  categories,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  gear?: Gear;
  categories: string[];
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const currency = useCurrency();
  const initial = gear?.data ?? {};
  const [buy, setBuy] = useState(gear ? gear.buy : false);
  const [name, setName] = useState(gear?.name ?? "");
  const [quantity, setQuantity] = useState(str(initial.quantity) || numText(initial.quantity));
  const [category, setCategory] = useState(str(initial.category));
  const [forEveryone, setForEveryone] = useState(initial.forEveryone === true);
  const [cost, setCost] = useState(numText(initial.cost));
  const [buyer, setBuyer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [bought, setBought] = useState(isBought(initial));
  const [notes, setNotes] = useState(str(initial.notes));
  const [localError, setLocalError] = useState("");
  const wasBuy = !!gear?.buy;

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    let data: Record<string, unknown> = {
      ...initial,
      itemMode: buy ? "buy" : "bring",
      quantity: quantity.trim(),
      category: category.trim(),
      forEveryone,
      notes: notes.trim(),
    };
    delete data.cost;
    delete data.bought;
    if (buy) {
      // У новой вещи «купить» отметки нет: вписанная цена — «куплено» (isBought).
      data = withPayer(
        { ...data, cost: toNumber(cost), bought: wasBuy ? bought : undefined },
        participants,
        buyer,
        "buyerUserId",
        "buyerName",
        initial
      );
    } else {
      delete data.buyerUserId;
      delete data.buyerName;
    }
    onSave(name.trim(), compact(data));
  }

  return (
    <Sheet
      title={gear ? name || gear.name : t("items.new", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={gear ? t("section.save", lang) : t("section.add", lang)}
      onClose={onClose}
      onSave={save}
      saving={saving}
      error={localError || error}
    >
      <SheetGroup>
        <FieldRow label={t("transport.type", lang)}>
          <Segmented
            size="sm"
            label={t("transport.type", lang)}
            value={buy ? "buy" : "bring"}
            onChange={(v) => setBuy(v === "buy")}
            options={[
              { value: "bring", label: t("items.bringOwn", lang) },
              { value: "buy", label: t("items.buy", lang) },
            ]}
          />
        </FieldRow>
        <TextField label={t("transport.name", lang)} value={name} onChange={setName} placeholder={t("items.namePlaceholder", lang)} autoFocus={!gear} />
        <TextField label={t("items.quantity", lang)} value={quantity} onChange={setQuantity} placeholder="1" />
        <TextField
          label={t("items.category", lang)}
          value={category}
          onChange={setCategory}
          placeholder={t("items.categoryPlaceholder", lang)}
          suggestions={categories}
        />
        <ToggleField label={t("admin.forEveryone", lang)} checked={forEveryone} onChange={setForEveryone} />
      </SheetGroup>
      {buy && (
        <SheetGroup>
          <TextField label={t("items.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} />
          <PersonField
            label={t("food.whoBuys", lang)}
            value={buyer}
            onChange={setBuyer}
            participants={participants}
            emptyLabel={t("section.nobody", lang).toLowerCase()}
          />
          {wasBuy && <ToggleField label={t("food.alreadyBought", lang)} checked={bought} onChange={setBought} />}
        </SheetGroup>
      )}
      <SheetGroup>
        <TextField label={t("transport.notes", lang)} value={notes} onChange={setNotes} placeholder={t("items.notesHint", lang)} />
      </SheetGroup>
    </Sheet>
  );
}
