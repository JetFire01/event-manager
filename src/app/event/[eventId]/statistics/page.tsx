"use client";

import { useState, useEffect, useCallback } from "react";
import { useEventSync } from "@/hooks/useEventSync";
import { useParams } from "next/navigation";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import {
  buyerLabel,
  formatDateRu,
  getAvailableMeals,
  getEventDayDates,
  Meal,
} from "@/lib/blocks";
import { groupMenuItems, mealLabel } from "@/components/MenuBlock";
import { calculateFinances, FinanceResult } from "@/lib/money";
import { useLang, t, blockTitle } from "@/lib/i18n";

interface EventData {
  id: string;
  title: string;
  description: string | null;
  eventTypeId: string | null;
  createdBy: string | null;
  lastActivity: string;
  participants: {
    id: string;
    attending: string;
    arrivalDay: number | null;
    userId: string;
    user: { id: string; nickname: string };
    surveyResponses: { blockId: string; response: string }[];
  }[];
  blocks: {
    id: string;
    type: string;
    title: string;
    config: string;
    items: {
      id: string;
      name: string;
      data: string;
      claims: {
        id: string;
        claimType: string;
        data: string;
        user: { id: string; nickname: string };
      }[];
    }[];
  }[];
  purchases: {
    id: string;
    category: string;
    item: string;
    amount: number;
    splitRule: string;
    buyer: { id: string; nickname: string };
  }[];
}

interface TemplateInfo {
  id: string;
  name: string;
}

export default function StatisticsPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const [event, setEvent] = useState<EventData | null>(null);
  const [finances, setFinances] = useState<FinanceResult | null>(null);
  const { lang } = useLang();
  const [editingDesc, setEditingDesc] = useState(false);
  const [descText, setDescText] = useState("");
  const [expandedBlocks, setExpandedBlocks] = useState<Record<string, boolean>>({});
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [editingType, setEditingType] = useState(false);

  useEffect(() => {
    fetch("/api/event-templates")
      .then((r) => (r.ok ? r.json() : []))
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  async function setEventType(eventTypeId: string) {
    await fetch(`/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventTypeId: eventTypeId || null }),
    });
    setEditingType(false);
    fetchEvent();
  }

  async function moveBlock(blockId: string, direction: "up" | "down") {
    await fetch(`/api/events/${eventId}/blocks`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blockId, direction }),
    });
    fetchEvent();
  }

  const fetchEvent = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}`);
    if (res.ok) {
      const data = await res.json();
      setEvent(data);
      setFinances(calculateFinances(data));
    }
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await fetchEvent();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchEvent]);

  useEventSync(eventId, {
    loaded: event?.lastActivity ?? null,
    onChange: fetchEvent,
    pause: () => editingDesc,
  });

  if (!event) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const attendees = event.participants.filter((p) => p.attending === "yes");

  // Equipment warnings
  const equipmentBlock = event.blocks.find((b) => b.type === "equipment");
  const unclaimedItems =
    equipmentBlock?.items.filter((item) => {
      const data = JSON.parse(item.data);
      return (
        data.itemMode !== "buy" &&
        !item.claims.some((c) => c.claimType === "bring")
      );
    }) || [];

  // Date & place
  const datePlaceBlock = event.blocks.find((b) => b.type === "date_place");
  const datePlaceConfig = datePlaceBlock
    ? JSON.parse(datePlaceBlock.config)
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{event.title}</h1>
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
                  await fetch(`/api/events/${eventId}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ description: descText.trim() }),
                  });
                  setEditingDesc(false);
                  fetchEvent();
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
            className="text-text-secondary mt-1 cursor-pointer hover:text-text-primary transition-colors"
            onClick={() => {
              setDescText(event.description || "");
              setEditingDesc(true);
            }}
          >
            {event.description}
          </p>
        ) : (
          <button
            className="text-sm text-accent hover:underline mt-1"
            onClick={() => {
              setDescText("");
              setEditingDesc(true);
            }}
          >
            {t("event.addDescription", lang)}
          </button>
        )}

        <div className="mt-3">
          {editingType ? (
            <div className="flex items-center gap-2">
              <select
                value={event.eventTypeId || ""}
                onChange={(e) => setEventType(e.target.value)}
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
              onClick={() => setEditingType(true)}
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

      {/* Date & Place */}
      {datePlaceConfig && datePlaceConfig.startDate && (
        <Card>
          <CardTitle>{t("stats.dateAndPlace", lang)}</CardTitle>
          <div className="mt-2 space-y-1">
            <p className="text-sm">
              {formatDateRu(datePlaceConfig.startDate, lang)}
              {datePlaceConfig.startTime && `, ${datePlaceConfig.startTime}`}
              {datePlaceConfig.endDate &&
                ` — ${formatDateRu(datePlaceConfig.endDate, lang)}`}
              {datePlaceConfig.endTime && `, ${datePlaceConfig.endTime}`}
            </p>
            {datePlaceConfig.place && (
              <p className="text-sm text-text-secondary">
                {datePlaceConfig.place}
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Finance Table */}
      {finances && finances.participants.length > 0 && (
        <Card padding="none">
          <div className="p-4 sm:p-5 border-b border-border-light">
            <CardTitle>
              {t("stats.participants", lang)} ({attendees.length}) — {t("stats.finances", lang)}
            </CardTitle>
            {finances.totalSpent > 0 && (
              <p className="text-sm text-text-secondary mt-1">
                {t("stats.totalSpent", lang)}: {finances.totalSpent.toFixed(2)}
              </p>
            )}
          </div>

          {/* Desktop table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-light bg-surface/50">
                  <th className="text-left px-4 py-3 font-medium text-text-secondary">
                    {t("stats.name", lang)}
                  </th>
                  <th className="text-right px-3 py-3 font-medium text-text-secondary">
                    {t("stats.purchases", lang)}
                  </th>
                  <th className="text-right px-3 py-3 font-medium text-text-secondary">
                    {t("stats.debt", lang)}
                  </th>
                  <th className="text-right px-3 py-3 font-medium text-text-secondary">
                    {t("stats.alcohol", lang)}
                  </th>
                  <th className="text-right px-3 py-3 font-medium text-text-secondary">
                    {t("stats.pyroFilm", lang)}
                  </th>
                  <th className="text-right px-3 py-3 font-medium text-text-secondary">
                    {t("stats.fuel", lang)}
                  </th>
                  <th className="text-right px-3 py-3 font-medium text-text-secondary">
                    {t("stats.total", lang)}
                  </th>
                  <th className="text-left px-3 py-3 font-medium text-text-secondary">
                    {t("stats.owesTo", lang)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {finances.participants.map((p) => (
                  <tr
                    key={p.userId}
                    className="border-b border-border-light last:border-0"
                  >
                    <td className="px-4 py-3 font-medium">{p.nickname}</td>
                    <td className="text-right px-3 py-3 text-success">
                      {p.purchases > 0 ? `+${p.purchases.toFixed(2)}` : "—"}
                    </td>
                    <td className="text-right px-3 py-3">
                      {p.foodAndGear > 0 ? p.foodAndGear.toFixed(2) : "—"}
                    </td>
                    <td className="text-right px-3 py-3">
                      {p.alcohol > 0 ? p.alcohol.toFixed(2) : "—"}
                    </td>
                    <td className="text-right px-3 py-3">
                      {p.optInCosts > 0 ? p.optInCosts.toFixed(2) : "—"}
                    </td>
                    <td className="text-right px-3 py-3">
                      {p.fuel > 0 ? p.fuel.toFixed(2) : "—"}
                    </td>
                    <td
                      className={`text-right px-3 py-3 font-semibold ${
                        p.total > 0
                          ? "text-success"
                          : p.total < 0
                          ? "text-destructive"
                          : ""
                      }`}
                    >
                      {p.total > 0
                        ? `+${p.total.toFixed(2)}`
                        : p.total < 0
                        ? p.total.toFixed(2)
                        : "0"}
                    </td>
                    <td className="px-3 py-3 text-xs text-text-secondary">
                      {p.debts.length > 0
                        ? p.debts
                            .map((d) => `${d.amount.toFixed(2)} → ${d.to}`)
                            .join(", ")
                        : p.total > 0
                        ? t("stats.oweHimShort", lang)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="lg:hidden divide-y divide-border-light">
            {finances.participants.map((p) => (
              <div key={p.userId} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{p.nickname}</span>
                  <span
                    className={`font-bold text-lg ${
                      p.total > 0
                        ? "text-success"
                        : p.total < 0
                        ? "text-destructive"
                        : ""
                    }`}
                  >
                    {p.total > 0
                      ? `+${p.total.toFixed(2)}`
                      : p.total.toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  {p.purchases > 0 && (
                    <>
                      <span className="text-text-secondary">{t("stats.purchases", lang)}</span>
                      <span className="text-right text-success">
                        +{p.purchases.toFixed(2)}
                      </span>
                    </>
                  )}
                  {p.foodAndGear > 0 && (
                    <>
                      <span className="text-text-secondary">{t("stats.debt", lang)}</span>
                      <span className="text-right">
                        {p.foodAndGear.toFixed(2)}
                      </span>
                    </>
                  )}
                  {p.alcohol > 0 && (
                    <>
                      <span className="text-text-secondary">{t("stats.alcohol", lang)}</span>
                      <span className="text-right">
                        {p.alcohol.toFixed(2)}
                      </span>
                    </>
                  )}
                  {p.optInCosts > 0 && (
                    <>
                      <span className="text-text-secondary">{t("stats.pyroFilm", lang)}</span>
                      <span className="text-right">
                        {p.optInCosts.toFixed(2)}
                      </span>
                    </>
                  )}
                  {p.fuel > 0 && (
                    <>
                      <span className="text-text-secondary">{t("stats.fuel", lang)}</span>
                      <span className="text-right">{p.fuel.toFixed(2)}</span>
                    </>
                  )}
                </div>
                {p.debts.length > 0 && (
                  <div className="text-xs text-text-secondary pt-1 border-t border-border-light">
                    {t("stats.owesLabel", lang)}{" "}
                    {p.debts
                      .map((d) => `${d.amount.toFixed(2)} → ${d.to}`)
                      .join(", ")}
                  </div>
                )}
                {p.total > 0 && (
                  <div className="text-xs text-success pt-1 border-t border-border-light">
                    {t("stats.owedBackAmount", lang)} {p.total.toFixed(2)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Non-attending participants */}
      {event.participants.filter((p) => p.attending !== "yes").length > 0 && (
        <div className="flex flex-wrap gap-2">
          {event.participants
            .filter((p) => p.attending !== "yes")
            .map((p) => (
              <Badge
                key={p.id}
                variant={p.attending === "no" ? "destructive" : "default"}
              >
                {p.user.nickname}
                {p.attending === "no" ? ` (${t("stats.notGoingLabel", lang)})` : " (?)"}
              </Badge>
            ))}
        </div>
      )}

      {/* Blocks overview — render each, with "unclaimed" right after equipment */}
      {event.blocks
        .filter((b) => b.type !== "date_place")
        .map((block, idx, arr) => {
          if (block.type === "menu") {
            return (
              <MenuStatsCard
                key={block.id}
                block={block}
                allBlocks={event.blocks}
                participants={event.participants}
                createdBy={event.createdBy ?? null}
                onMoveUp={idx > 0 ? () => moveBlock(block.id, "up") : undefined}
                onMoveDown={idx < arr.length - 1 ? () => moveBlock(block.id, "down") : undefined}
              />
            );
          }
          const isFood = block.type === "food";
          const isAlcohol = block.type === "alcohol";
          const isCollapsible = isFood || isAlcohol;
          const isExpanded = !isCollapsible || expandedBlocks[block.id];
          const foodWishes = isFood
            ? event.participants
                .map((p) => {
                  const sr = p.surveyResponses.find((r) => r.blockId === block.id);
                  if (!sr) return null;
                  try {
                    const data = JSON.parse(sr.response);
                    const w = (data.wishes as string | undefined)?.trim();
                    return w ? { nickname: p.user.nickname, text: w } : null;
                  } catch {
                    return null;
                  }
                })
                .filter((x): x is { nickname: string; text: string } => x !== null)
            : [];
          return (
          <div key={block.id}>
            <Card>
              <div className="flex items-center justify-between mb-2">
                <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
                <div className="flex gap-0.5 items-center">
                  {idx > 0 && (
                    <button onClick={() => moveBlock(block.id, "up")} className="px-1.5 py-1 text-text-secondary hover:text-text-primary transition-colors text-lg leading-none">↑</button>
                  )}
                  {idx < arr.length - 1 && (
                    <button onClick={() => moveBlock(block.id, "down")} className="px-1.5 py-1 text-text-secondary hover:text-text-primary transition-colors text-lg leading-none">↓</button>
                  )}
                </div>
              </div>
              {isFood && foodWishes.length > 0 && (
                <div className="mb-3 p-3 bg-surface rounded-[var(--radius-apple)]">
                  <p className="text-sm font-medium text-text-primary mb-2">
                    {t("food.wishesTitle", lang)}
                  </p>
                  <ul className="space-y-1">
                    {foodWishes.map((w, i) => (
                      <li key={i} className="text-sm text-text-secondary">
                        <span className="font-medium text-text-primary">{w.nickname}:</span>{" "}
                        {w.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {isCollapsible && block.items.length > 0 && (
                <button
                  onClick={() =>
                    setExpandedBlocks((prev) => ({
                      ...prev,
                      [block.id]: !prev[block.id],
                    }))
                  }
                  className="flex items-center gap-2 text-sm text-accent hover:underline mb-2"
                >
                  <span>{isExpanded ? "▼" : "▶"}</span>
                  <span>
                    {isExpanded ? t("common.collapse", lang) : t("common.expand", lang)} (
                    {block.items.length} {t("common.itemsCount", lang)})
                  </span>
                </button>
              )}
              {block.items.length === 0 ? (
                <p className="text-sm text-text-tertiary mt-2">
                  {t("stats.noItems", lang)}
                </p>
              ) : isExpanded ? (
                <div className="mt-3 space-y-2">
                  {block.items.map((item) => {
                    const data = JSON.parse(item.data);
                    const claims = item.claims;
                    return (
                      <div
                        key={item.id}
                        className="flex items-start justify-between text-sm border-b border-border-light pb-2 last:border-0"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium whitespace-pre-wrap">{item.name}</span>
                            {data.quantity && (
                              <span className="text-text-secondary">
                                ({data.quantity})
                              </span>
                            )}
                            {data.forEveryone && (
                              <Badge variant="warning">{t("common.forAll", lang)}</Badge>
                            )}
                            {data.itemMode === "buy" && (
                              <Badge variant="accent">{t("admin.buy", lang)}</Badge>
                            )}
                            {data.transportType === "car" && (
                              <Badge variant="accent">{t("admin.car", lang)}</Badge>
                            )}
                          </div>
                          {data.cost !== undefined && data.cost !== "" && (
                            <p className="text-xs text-text-secondary">
                              {t("common.priceLabel", lang)} – {data.cost}
                              {buyerLabel(event.participants, data.buyerUserId, data.buyerName) &&
                                ` (${buyerLabel(event.participants, data.buyerUserId, data.buyerName)})`}
                            </p>
                          )}
                          {data.fuelCost !== undefined &&
                            data.fuelCost !== "" && (
                              <p className="text-xs text-text-secondary">
                                {t("common.fuelLabel", lang)} – {data.fuelCost}
                                {buyerLabel(event.participants, data.fuelBuyerUserId, data.fuelBuyerName) &&
                                  ` (${buyerLabel(event.participants, data.fuelBuyerUserId, data.fuelBuyerName)})`}
                              </p>
                            )}
                          {data.departureDate && (
                            <p className="text-xs text-text-tertiary">
                              {t("common.departure", lang)}: {formatDateRu(data.departureDate, lang)}
                            </p>
                          )}
                          {data.notes && (
                            <p className="text-xs text-text-tertiary">
                              {data.notes}
                            </p>
                          )}
                          {claims.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {claims.map((c) => (
                                <Badge key={c.id} variant="accent">
                                  {c.user.nickname}
                                  {c.claimType === "bring" && ` ${t("stats.brings", lang)}`}
                                  {c.claimType === "book_spot" && ` ${t("stats.booked", lang)}`}
                                  {c.claimType === "book_seat" && ` ${t("stats.rides", lang)}`}
                                  {c.claimType === "opt_in" && ` ${t("stats.participates", lang)}`}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                        {data.source && (
                          <span className="text-text-tertiary text-xs">
                            {data.source}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </Card>

            {/* "Никто не берёт" right after equipment block */}
            {block.type === "equipment" && unclaimedItems.length > 0 && (
              <Card className="border-2 border-warning/30 mt-4">
                <CardTitle>{t("stats.nobodyBrings", lang)}</CardTitle>
                <div className="mt-2 space-y-1">
                  {unclaimedItems.map((item) => {
                    const data = JSON.parse(item.data);
                    return (
                      <p key={item.id} className="text-sm text-warning">
                        {item.name}
                        {data.quantity && ` — ${data.quantity}`}
                        {data.forEveryone && ` (${t("stats.forEveryone", lang)})`}
                      </p>
                    );
                  })}
                </div>
              </Card>
            )}
          </div>
          );
        })}

      {/* Refresh */}
      <div className="text-center pb-4">
        <button
          onClick={fetchEvent}
          className="text-sm text-accent hover:underline"
        >
          {t("stats.refresh", lang)}
        </button>
      </div>
    </div>
  );
}

function MenuStatsCard({
  block,
  allBlocks,
  participants,
  createdBy,
  onMoveUp,
  onMoveDown,
}: {
  block: EventData["blocks"][number];
  allBlocks: EventData["blocks"];
  participants: EventData["participants"];
  createdBy: string | null;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const { lang } = useLang();
  const dp = allBlocks.find((b) => b.type === "date_place");
  let startDate: string | undefined;
  let endDate: string | undefined;
  let startTime: string | undefined;
  let endTime: string | undefined;
  if (dp) {
    try {
      const cfg = JSON.parse(dp.config);
      startDate = cfg.startDate || undefined;
      endDate = cfg.endDate || undefined;
      startTime = cfg.startTime || undefined;
      endTime = cfg.endTime || undefined;
    } catch {}
  }

  const totalDays = !startDate
    ? 0
    : !endDate
    ? 1
    : Math.max(
        1,
        Math.floor(
          (new Date(endDate).getTime() - new Date(startDate).getTime()) /
            86400000
        ) + 1
      );
  const dates = getEventDayDates(startDate, totalDays);
  const itemsByCell = groupMenuItems(block.items);
  const nickById = new Map<string, string>();
  for (const p of participants) nickById.set(p.user.id, p.user.nickname);

  return (
    <div>
      <Card>
        <div className="flex items-center justify-between mb-2">
          <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
          <div className="flex gap-0.5 items-center">
            {onMoveUp && (
              <button
                onClick={onMoveUp}
                className="px-1.5 py-1 text-text-secondary hover:text-text-primary transition-colors text-lg leading-none"
              >
                ↑
              </button>
            )}
            {onMoveDown && (
              <button
                onClick={onMoveDown}
                className="px-1.5 py-1 text-text-secondary hover:text-text-primary transition-colors text-lg leading-none"
              >
                ↓
              </button>
            )}
          </div>
        </div>

        {totalDays === 0 ? (
          <p className="text-sm text-text-tertiary">
            {t("menu.noDates", lang)}
          </p>
        ) : block.items.length === 0 ? (
          <p className="text-sm text-text-tertiary">{t("stats.noItems", lang)}</p>
        ) : (
          <div className="space-y-3">
            {dates.map((date, dayIndex) => {
              const meals: Meal[] = getAvailableMeals(
                startTime,
                endTime,
                dayIndex,
                totalDays
              );
              const dayHasItems = meals.some(
                (m) => (itemsByCell.get(`${dayIndex}:${m}`) || []).length > 0
              );
              if (!dayHasItems) return null;
              return (
                <div
                  key={dayIndex}
                  className="border border-border-light rounded-[var(--radius-apple)] p-3"
                >
                  <div className="text-sm font-medium mb-2">
                    {formatDateRu(date, lang)}
                  </div>
                  <div className="space-y-2">
                    {meals.map((meal) => {
                      const items =
                        itemsByCell.get(`${dayIndex}:${meal}`) || [];
                      if (items.length === 0) return null;
                      return (
                        <div key={meal}>
                          <div className="text-xs uppercase tracking-wide text-text-secondary mb-1">
                            {mealLabel(meal, lang)}
                          </div>
                          <ul className="space-y-1">
                            {items.map((it) => {
                              const resolvedOwnerId = it.ownerId ?? createdBy;
                              const ownerNickname = resolvedOwnerId
                                ? nickById.get(resolvedOwnerId)
                                : undefined;
                              return (
                                <li
                                  key={it.id}
                                  className="flex items-center gap-2 text-sm"
                                >
                                  <span>{it.name}</span>
                                  {ownerNickname && (
                                    <Badge variant="accent">
                                      {ownerNickname}
                                    </Badge>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
