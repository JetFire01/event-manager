"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useCurrency, useEventDetails, useMoney } from "@/components/event/EventContext";
import { EmptyCard, ErrorText, Group, Pill, SectionHeader } from "@/components/event/Section";
import { TextField } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { t, useLang } from "@/lib/i18n";
import { eventApi } from "@/lib/event-api";
import { toNumber } from "@/lib/items";
import { PACKED, PACK_GROUPS, isDone, isShopping, packCounts, packingList, type PackItem } from "@/lib/packing";

type Lang = "ru" | "en";

// «Мои вещи»: что я обещал взять или купить. «Взять» отмечается «упаковано», «Купить», продукты
// и алкоголь — «куплено» (та же отметка, что «Купил» в «Еде и покупках»). Отметка «куплено» у
// позиции без цены сначала спрашивает цену; снятая отметка цену не трогает.
export default function PackingPage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const { event } = useEventDetails();
  const actions = useItemActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [pricing, setPricing] = useState<PackItem | null>(null);
  const title = t("section.packing", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const list = packingList(event, user.userId, lang);
  const counts = packCounts(list);
  const readOnly = !!event.archivedAt;

  // Снятая отметка — bought: false, цена остаётся.
  const boughtData = (item: PackItem, bought: boolean, cost?: number) => ({
    ...item.data,
    bought,
    ...(cost !== undefined && { cost }),
  });

  async function toggle(item: PackItem) {
    if (busy) return;
    if (isShopping(item) && !item.bought && !(item.cost > 0)) {
      actions.setError("");
      setPricing(item);
      return;
    }
    setBusy(item.id);
    await actions.run(() =>
      isShopping(item)
        ? eventApi.updateItem(event!.id, item.blockId, item.id, item.name, boughtData(item, !item.bought))
        : item.packedClaimId
          ? eventApi.unclaim(event!.id, item.packedClaimId)
          : eventApi.claim(event!.id, item.id, PACKED)
    );
    setBusy(null);
  }

  const groups = PACK_GROUPS.map((group) => ({ group, items: list.filter((i) => i.group === group) }));
  const progress = (key: "packing.progress" | "packing.boughtProgress", n: number, m: number) =>
    m > 0 && (
      <Pill tone={n === m ? "positive" : "neutral"}>
        {t(key, lang).replace("{n}", String(n)).replace("{m}", String(m))}
      </Pill>
    );

  return (
    <>
      <SectionHeader
        title={title}
        aside={
          list.length > 0 && (
            <span className="flex flex-wrap justify-end gap-2">
              {progress("packing.progress", counts.packed, counts.toPack)}
              {progress("packing.boughtProgress", counts.bought, counts.toBuy)}
            </span>
          )
        }
      />
      {actions.error && <ErrorText>{actions.error}</ErrorText>}
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <Group key={g.group} label={t(`packing.${g.group}`, lang)}>
              {g.items.map((item) => (
                <PackRow
                  key={item.id}
                  item={item}
                  lang={lang}
                  disabled={readOnly || busy === item.id}
                  onToggle={() => toggle(item)}
                />
              ))}
            </Group>
          )
      )}
      {list.length === 0 ? (
        <EmptyCard>{t("packing.empty", lang)}</EmptyCard>
      ) : (
        <p className="mx-5 text-[13px] text-text-secondary">{t("packing.botHint", lang)}</p>
      )}
      {pricing && (
        <PriceSheet
          item={pricing}
          lang={lang}
          saving={actions.saving}
          error={actions.error}
          onClose={() => {
            setPricing(null);
            actions.setError("");
          }}
          onSave={async (cost) => {
            if (await actions.save(pricing.blockId, pricing.id, pricing.name, boughtData(pricing, true, cost)))
              setPricing(null);
          }}
        />
      )}
    </>
  );
}

function PackRow({
  item,
  lang,
  disabled,
  onToggle,
}: {
  item: PackItem;
  lang: Lang;
  disabled: boolean;
  onToggle: () => void;
}) {
  const fmt = useMoney();
  const done = isDone(item);
  const sub = [item.amount, item.cost > 0 ? fmt(item.cost) : "", item.everyone ? t("items.eachOwn", lang) : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="ml-5 pr-5 py-[11px] flex items-center gap-3 border-t border-border-light first:border-t-0">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={item.name}
        disabled={disabled}
        onClick={onToggle}
        className={`flex-none w-6 h-6 rounded-full border-2 flex items-center justify-center text-[13px] font-bold disabled:opacity-60 ${
          done ? "bg-positive border-positive text-white" : "border-text-tertiary"
        }`}
      >
        {done ? "✓" : ""}
      </button>
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] break-words ${done ? "text-text-secondary line-through" : "text-text-primary"}`}>
          {item.name}
        </span>
        {sub && <span className="block text-[13px] text-text-secondary">{sub}</span>}
      </span>
    </div>
  );
}

// Окно при первой отметке «куплено»: название и цена. Пустая цена — просто «куплено».
// Поменять цену потом — в разделе позиции, в режиме изменения.
function PriceSheet({
  item,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  item: PackItem;
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (cost: number | undefined) => void;
}) {
  const currency = useCurrency();
  const [cost, setCost] = useState("");
  return (
    <Sheet
      title={item.name}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={t("section.done", lang)}
      onClose={onClose}
      onSave={() => onSave(toNumber(cost))}
      saving={saving}
      error={error}
    >
      <SheetGroup label={t("packing.priceHint", lang)}>
        <TextField label={t("items.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} autoFocus />
      </SheetGroup>
    </Sheet>
  );
}
