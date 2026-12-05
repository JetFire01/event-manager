"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useEventDetails } from "@/components/event/EventContext";
import { EmptyCard, ErrorText, Group, Pill, SectionHeader } from "@/components/event/Section";
import { useItemActions } from "@/components/event/useItemActions";
import { t, useLang } from "@/lib/i18n";
import { eventApi } from "@/lib/event-api";
import { PACKED, packingList, type PackItem } from "@/lib/packing";

type Lang = "ru" | "en";

// «Мои вещи»: что я обещал взять или купить, с галочками «упаковано».
export default function PackingPage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const { event } = useEventDetails();
  const actions = useItemActions();
  const [busy, setBusy] = useState<string | null>(null);
  const title = t("section.packing", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const list = packingList(event, user.userId);
  const packed = list.filter((i) => i.packedClaimId).length;
  const readOnly = !!event.archivedAt;

  async function toggle(item: PackItem) {
    if (busy) return;
    setBusy(item.id);
    await actions.run(() =>
      item.packedClaimId
        ? eventApi.unclaim(event!.id, item.packedClaimId)
        : eventApi.claim(event!.id, item.id, PACKED)
    );
    setBusy(null);
  }

  const groups = [
    { key: "packing.take" as const, items: list.filter((i) => !i.buy) },
    { key: "packing.buy" as const, items: list.filter((i) => i.buy) },
  ];

  return (
    <>
      <SectionHeader
        title={title}
        aside={
          list.length > 0 && (
            <Pill tone={packed === list.length ? "positive" : "neutral"}>
              {t("packing.progress", lang).replace("{n}", String(packed)).replace("{m}", String(list.length))}
            </Pill>
          )
        }
      />
      {actions.error && <ErrorText>{actions.error}</ErrorText>}
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <Group key={g.key} label={t(g.key, lang)}>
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
  const packed = !!item.packedClaimId;
  const sub = [item.amount, item.everyone ? t("items.eachOwn", lang) : ""].filter(Boolean).join(" · ");
  return (
    <div className="ml-5 pr-5 py-[11px] flex items-center gap-3 border-t border-border-light first:border-t-0">
      <button
        type="button"
        role="checkbox"
        aria-checked={packed}
        aria-label={item.name}
        disabled={disabled}
        onClick={onToggle}
        className={`flex-none w-6 h-6 rounded-full border-2 flex items-center justify-center text-[13px] font-bold disabled:opacity-60 ${
          packed ? "bg-positive border-positive text-white" : "border-text-tertiary"
        }`}
      >
        {packed ? "✓" : ""}
      </button>
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] break-words ${packed ? "text-text-secondary line-through" : "text-text-primary"}`}>
          {item.name}
        </span>
        {sub && <span className="block text-[13px] text-text-secondary">{sub}</span>}
      </span>
      {item.buy && (
        <Pill tone={item.bought ? "positive" : "notice"}>
          {t(item.bought ? "food.bought" : "food.notBought", lang)}
        </Pill>
      )}
    </div>
  );
}
