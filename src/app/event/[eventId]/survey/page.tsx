"use client";

import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { useEventSync } from "@/hooks/useEventSync";
import { Card, CardTitle, CardDescription } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import {
  buyerLabel,
  formatDateRu,
  getAvailableMeals,
  getEventDayDates,
} from "@/lib/blocks";
import { MealCell, groupMenuItems } from "@/components/MenuBlock";
import { carSeats, seatLegs, tentSpots } from "@/lib/seats";
import { stayOf, staysOverlap } from "@/lib/lodging";
import { useLang, t, blockTitle, serverError } from "@/lib/i18n";
import { useSurveyState } from "@/components/event/SurveyState";
import { currencyOf, DEFAULT_CURRENCY, formatMoney, type Currency } from "@/lib/currency";
import { BuyStatus } from "@/components/event/BuyStatus";
import { eventApi } from "@/lib/event-api";
import { isBought, payerId } from "@/lib/items";
import { formatAlcoholQuantity } from "@/lib/quantity";

interface BlockData {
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
}

interface ParticipantData {
  id: string;
  attending: string;
  arrivalDay: number | null;
  userId: string;
  surveyDoneAt?: string | null;
  surveyResponses: { blockId: string; response: string; version: number }[];
}

interface EventInfo {
  id: string;
  currency?: string;
  lastActivity: string;
  createdBy: string | null;
  blocks: BlockData[];
  participants: (ParticipantData & { user: { id: string; nickname: string } })[];
}

type SurveyItem = BlockData["items"][number];
type Participants = EventInfo["participants"];

// «Куплю» / «Купил» в опроснике сохраняются в позиции сразу, как «Беру».
const SurveyBuy = createContext<(blockId: string, item: SurveyItem, changes: Record<string, unknown>) => void>(
  () => {}
);

function parseData(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

// Статус покупки у вещи «купить», продукта или напитка; если покупает другой — его имя.
function SurveyBuyStatus({ blockId, item, participants }: { blockId: string; item: SurveyItem; participants: Participants }) {
  const { lang } = useLang();
  const { user } = useAuth();
  const onBuy = useContext(SurveyBuy);
  if (!user) return null;
  const data = parseData(item.data);
  const row = {
    bought: isBought(data),
    buyer: buyerLabel(participants, data.buyerUserId, data.buyerName),
    buyerId: payerId(participants, data.buyerUserId, data.buyerName),
  };
  return (
    <span className="flex-none flex items-center gap-2">
      {row.buyer && row.buyerId !== user.userId && <span className="text-xs text-text-secondary">{row.buyer}</span>}
      <BuyStatus
        row={row}
        me={user.userId}
        lang={lang}
        onTake={() => onBuy(blockId, item, { buyerUserId: user.userId, buyerName: user.nickname })}
        onBought={() => onBuy(blockId, item, { bought: true })}
      />
    </span>
  );
}

// Валюта тусовки для цен в опроснике (страница живёт вне EventProvider).
const SurveyCurrency = createContext<Currency>(DEFAULT_CURRENCY);

// «120 BYN»; старое значение не числом — как было, с кодом валюты.
function Money({ value }: { value: unknown }) {
  const currency = useContext(SurveyCurrency);
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return <>{Number.isFinite(n) ? formatMoney(n, currency) : `${value}\u00a0${currency}`}</>;
}

export default function SurveyPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const { user, isLoading } = useAuth();
  const { lang } = useLang();
  const survey = useSurveyState();
  const [blocks, setBlocks] = useState<BlockData[]>([]);
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [participants, setParticipants] = useState<
    EventInfo["participants"]
  >([]);
  const [createdBy, setCreatedBy] = useState<string | null>(null);
  const [lastActivity, setLastActivity] = useState<string | null>(null);
  const [attending, setAttending] = useState("yes");
  const [startDateStr, setStartDateStr] = useState("");
  const [endDateStr, setEndDateStr] = useState("");
  const [eventStartDate, setEventStartDate] = useState("");
  const [eventEndDate, setEventEndDate] = useState("");
  const [responses, setResponses] = useState<Record<string, Record<string, unknown>>>({});
  const [responseVersions, setResponseVersions] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  // Несохранённые правки: id блоков, а также "attending" и "dates".
  // Их нельзя затирать данными с сервера.
  const dirtyRef = useRef<Set<string>>(new Set());

  const fetchData = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}`);
    if (res.ok) {
      const data: EventInfo = await res.json();
      setBlocks(data.blocks);
      setCurrency(currencyOf(data.currency));
      setParticipants(data.participants);
      setCreatedBy(data.createdBy ?? null);
      setLastActivity(data.lastActivity);

      // Get event dates from date_place block
      const datePlaceBlock = data.blocks.find((b) => b.type === "date_place");
      if (datePlaceBlock) {
        const cfg = JSON.parse(datePlaceBlock.config);
        if (cfg.startDate) setEventStartDate(cfg.startDate);
        if (cfg.endDate) setEventEndDate(cfg.endDate);
      }

      const myParticipant = data.participants.find(
        (p) => p.user?.id === user?.userId
      );
      // Опросник проходят один раз; дальше свои ответы правят в разделах «События».
      if (myParticipant?.surveyDoneAt) {
        router.replace(`/event/${eventId}/overview`);
        return;
      }
      if (myParticipant) {
        const dirty = dirtyRef.current;
        if (!dirty.has("attending")) setAttending(myParticipant.attending);

        const existing: Record<string, Record<string, unknown>> = {};
        const versions: Record<string, number> = {};
        for (const sr of myParticipant.surveyResponses) {
          existing[sr.blockId] = JSON.parse(sr.response);
          versions[sr.blockId] = sr.version;
        }
        // У блоков с правками оставляем и ответ, и версию, на которой он основан:
        // если сервер ушёл вперёд, сохранение честно вернёт конфликт.
        const keepDirty = <T,>(fresh: Record<string, T>, prev: Record<string, T>) => {
          const merged = { ...fresh };
          for (const key of dirty) {
            // Правка дат — это правка блока date_place.
            const id = key === "dates" ? datePlaceBlock?.id : key;
            if (!id) continue;
            if (id in prev) merged[id] = prev[id];
            else delete merged[id];
          }
          return merged;
        };
        setResponses((prev) => keepDirty(existing, prev));
        setResponseVersions((prev) => keepDirty(versions, prev));

        // Load saved dates
        const attendanceResp = existing[data.blocks.find(b => b.type === "date_place")?.id || ""];
        if (attendanceResp && !dirty.has("dates")) {
          if (attendanceResp.startDate) setStartDateStr(attendanceResp.startDate as string);
          if (attendanceResp.endDate) setEndDateStr(attendanceResp.endDate as string);
        }
      }
    }
  }, [eventId, user?.userId, router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await fetchData();
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchData]);

  useEventSync(eventId, {
    loaded: lastActivity,
    onChange: () => {
      if (dirtyRef.current.size === 0) fetchData();
    },
    pause: () => dirtyRef.current.size > 0,
  });

  function markDirty(key: string) {
    dirtyRef.current.add(key);
  }

  function updateResponse(blockId: string, key: string, value: unknown) {
    markDirty(blockId);
    setResponses((prev) => ({
      ...prev,
      [blockId]: { ...(prev[blockId] || {}), [key]: value },
    }));
  }

  async function putResponse(
    blockId: string,
    response: Record<string, unknown>
  ): Promise<{ ok: boolean; conflict?: boolean }> {
    const expectedVersion = responseVersions[blockId] ?? 0;
    const res = await fetch(`/api/events/${eventId}/responses`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blockId, response, expectedVersion }),
    });
    if (res.status === 409) {
      const data = await res.json();
      if (data.current) {
        setResponses((prev) => ({ ...prev, [blockId]: data.current.response }));
        setResponseVersions((prev) => ({ ...prev, [blockId]: data.current.version }));
        dirtyRef.current.delete(blockId);
        if (blocks.some((b) => b.id === blockId && b.type === "date_place")) {
          setStartDateStr(data.current.response.startDate || "");
          setEndDateStr(data.current.response.endDate || "");
          dirtyRef.current.delete("dates");
        }
      }
      return { ok: false, conflict: true };
    }
    if (res.ok) {
      const data = await res.json();
      if (typeof data.version === "number") {
        setResponseVersions((prev) => ({ ...prev, [blockId]: data.version }));
      }
      dirtyRef.current.delete(blockId);
      return { ok: true };
    }
    return { ok: false };
  }

  async function handleSave() {
    setSaving(true);
    setConflictNotice(null);

    await fetch(`/api/events/${eventId}/responses`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attending,
        arrivalDay: startDateStr ? 1 : null,
      }),
    });

    let anyConflict = false;

    const datePlaceBlock = blocks.find((b) => b.type === "date_place");
    if (datePlaceBlock) {
      const r = await putResponse(datePlaceBlock.id, {
        startDate: startDateStr,
        endDate: endDateStr,
      });
      if (r.conflict) anyConflict = true;
      if (r.ok) dirtyRef.current.delete("dates");
    }

    for (const [blockId, response] of Object.entries(responses)) {
      // Даты уже отправлены выше: второй запрос с той же версией дал бы ложный конфликт.
      if (blockId === datePlaceBlock?.id) continue;
      const r = await putResponse(blockId, response);
      if (r.conflict) anyConflict = true;
    }

    setSaving(false);

    if (anyConflict) {
      setConflictNotice(
        t("survey.conflictSome", lang)
      );
      return;
    }

    dirtyRef.current.clear();
    const done = await fetch(`/api/events/${eventId}/responses`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surveyDone: true }),
    }).catch(() => null);
    if (done?.ok) survey.markDone();
    router.push(`/event/${eventId}/overview`);
  }

  async function makeClaim(
    blockItemId: string,
    claimType: string,
    data?: Record<string, unknown>
  ) {
    const res = await fetch(`/api/events/${eventId}/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blockItemId, claimType, data }),
    });
    if (res.status === 409) setConflictNotice(t("survey.seatsTaken", lang));
    fetchData();
  }

  async function buyItem(blockId: string, item: SurveyItem, changes: Record<string, unknown>) {
    const res = await eventApi.updateItem(eventId, blockId, item.id, item.name, { ...parseData(item.data), ...changes });
    if (!res.ok) setConflictNotice(serverError(res.error ?? "", lang) || t("section.error", lang));
    fetchData();
  }

  async function removeClaim(claimId: string) {
    await fetch(`/api/events/${eventId}/claims?claimId=${claimId}`, {
      method: "DELETE",
    });
    fetchData();
  }

  async function addBlockItem(
    blockId: string,
    name: string,
    data?: Record<string, unknown>
  ) {
    const currentResp = responses[blockId];
    if (currentResp !== undefined) {
      const r = await putResponse(blockId, currentResp);
      if (r.conflict) {
        setConflictNotice(
          t("survey.conflictBlock", lang)
        );
        return;
      }
    }
    await fetch(`/api/events/${eventId}/blocks/${blockId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, data: data || {} }),
    });
    await fetchData();
  }

  async function removeBlockItem(blockId: string, itemId: string) {
    await fetch(
      `/api/events/${eventId}/blocks/${blockId}/items?itemId=${itemId}`,
      { method: "DELETE" }
    );
    await fetchData();
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <Card className="text-center py-12">
        <p className="text-text-secondary">{t("survey.loginRequired", lang)}</p>
      </Card>
    );
  }

  return (
    <SurveyCurrency.Provider value={currency}>
    <SurveyBuy.Provider value={buyItem}>
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("survey.title", lang)}</h1>

      {conflictNotice && (
        <div className="rounded-[var(--radius-apple)] border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-200 flex items-start justify-between gap-3">
          <span>{conflictNotice}</span>
          <button
            onClick={() => setConflictNotice(null)}
            className="text-xs underline shrink-0"
          >
            {t("common.close", lang)}
          </button>
        </div>
      )}

      {/* Attendance */}
      <Card>
        <CardTitle>{t("survey.attendance", lang)}</CardTitle>
        <CardDescription>{t("survey.areYouGoing", lang)}</CardDescription>
        <div className="flex gap-2 mt-3">
          {(["yes", "no"] as const).map((v) => (
            <button
              key={v}
              onClick={() => {
                markDirty("attending");
                setAttending(v);
              }}
              className={`px-4 py-2 rounded-[var(--radius-apple)] text-sm font-medium transition-all ${
                attending === v
                  ? "bg-accent text-white"
                  : "bg-surface text-text-secondary hover:bg-surface/80"
              }`}
            >
              {v === "yes" ? t("survey.yes", lang) : t("survey.no", lang)}
            </button>
          ))}
        </div>
        {attending === "yes" && eventStartDate && (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-text-primary">{t("survey.arrivalDate", lang)}</label>
                <input
                  type="date"
                  min={eventStartDate}
                  max={eventEndDate || eventStartDate}
                  value={startDateStr}
                  onChange={(e) => {
                    markDirty("dates");
                    setStartDateStr(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-text-primary">{t("survey.departureDate", lang)}</label>
                <input
                  type="date"
                  min={startDateStr || eventStartDate}
                  max={eventEndDate || eventStartDate}
                  value={endDateStr}
                  onChange={(e) => {
                    markDirty("dates");
                    setEndDateStr(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
                />
              </div>
            </div>
            {startDateStr && (
              <p className="text-sm text-text-secondary">
                {formatDateRu(startDateStr, lang)}
                {endDateStr && ` — ${formatDateRu(endDateStr, lang)}`}
              </p>
            )}
          </div>
        )}
        {attending === "yes" && !eventStartDate && (
          <p className="text-xs text-text-tertiary mt-2">
            {t("survey.datesNotSet", lang)}
          </p>
        )}
      </Card>

      {/* Block-specific surveys */}
      {blocks.filter(b => b.type !== "date_place").map((block) => (
        <BlockSurvey
          key={block.id}
          block={block}
          allBlocks={blocks}
          participants={participants}
          createdBy={createdBy}
          response={responses[block.id] || {}}
          onUpdate={(key, value) => updateResponse(block.id, key, value)}
          userId={user.userId}
          onClaim={makeClaim}
          onRemoveClaim={removeClaim}
          onAddItem={addBlockItem}
          onDeleteItem={(itemId) => removeBlockItem(block.id, itemId)}
        />
      ))}

      {/* Save */}
      <div className="sticky bottom-12 sm:bottom-4 z-20">
        <Button
          onClick={handleSave}
          disabled={saving}
          className="w-full shadow-[var(--shadow-apple-lg)]"
          size="lg"
        >
          {saving ? t("survey.saving", lang) : t("survey.save", lang)}
        </Button>
      </div>
    </div>
    </SurveyBuy.Provider>
    </SurveyCurrency.Provider>
  );
}

function BlockSurvey({
  block,
  allBlocks,
  participants,
  createdBy,
  response,
  onUpdate,
  userId,
  onClaim,
  onRemoveClaim,
  onAddItem,
  onDeleteItem,
}: {
  block: BlockData;
  allBlocks: BlockData[];
  participants: EventInfo["participants"];
  createdBy: string | null;
  response: Record<string, unknown>;
  onUpdate: (key: string, value: unknown) => void;
  userId: string;
  onClaim: (blockItemId: string, claimType: string, data?: Record<string, unknown>) => void;
  onRemoveClaim: (claimId: string) => void;
  onAddItem: (blockId: string, name: string, data?: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => void;
}) {
  const { lang } = useLang();
  const type = block.type;

  if (type === "menu") {
    return (
      <MenuBlockSurvey
        block={block}
        allBlocks={allBlocks}
        participants={participants}
        createdBy={createdBy}
        userId={userId}
        onAddItem={onAddItem}
        onDeleteItem={onDeleteItem}
      />
    );
  }

  // Alcohol preference keys (stored in DB) → display labels
  const alcoholOptions = [
    { key: "all", label: t("survey.all", lang) },
    { key: "none", label: t("survey.dontDrink", lang) },
    { key: "only", label: t("survey.drinkOnly", lang) },
  ];

  if (type === "alcohol") {
    return (
      <AlcoholBlockSurvey
        block={block}
        participants={participants}
        response={response}
        onUpdate={onUpdate}
        onAddItem={onAddItem}
        alcoholOptions={alcoholOptions}
      />
    );
  }

  if (type === "food") {
    return (
      <FoodBlockSurvey block={block} participants={participants} />
    );
  }

  if (type === "transport") {
    // Каждая сторона — отдельная строка: на «туда и обратно» записываются в каждую сторону отдельно.
    const legsOf = (kind: string) =>
      block.items.flatMap((item) => {
        const data = JSON.parse(item.data);
        if (data.transportType !== kind) return [];
        const legs = seatLegs(data);
        return legs.map((leg) => ({
          item,
          data,
          leg,
          key: `${item.id}:${leg.direction}`,
          label: legs.length > 1 || leg.direction === "back" ? t(`transport.${leg.direction}`, lang) : "",
          riders: item.claims.filter((c) => c.claimType === leg.claimType),
          myBooking: item.claims.find((c) => c.claimType === leg.claimType && c.user.id === userId),
        }));
      });
    const cars = legsOf("car");
    const others = legsOf("other");
    const hasCars = cars.length > 0;
    // В каждую сторону — один транспорт: записан туда — «Сесть» туда больше нигде нет.
    const myDirections = new Set(
      block.items.flatMap((item) => {
        const legs = seatLegs(JSON.parse(item.data));
        return legs
          .filter((leg) => item.claims.some((c) => c.claimType === leg.claimType && c.user.id === userId))
          .map((leg) => leg.direction);
      })
    );

    return (
      <Card>
        <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
        <CardDescription>{t("survey.howTravel", lang)}</CardDescription>
        <div className="flex gap-2 mt-3">
          <button
            onClick={() => onUpdate("mode", "passenger")}
            disabled={!hasCars}
            className={`px-4 py-2 rounded-[var(--radius-apple)] text-sm font-medium transition-all ${
              response.mode === "passenger"
                ? "bg-accent text-white"
                : !hasCars
                ? "bg-surface text-text-tertiary cursor-not-allowed"
                : "bg-surface text-text-secondary hover:bg-surface/80"
            }`}
          >
            {t("survey.passenger", lang)}
            {!hasCars && <span className="block text-xs">{t("survey.noCars", lang)}</span>}
          </button>
          <button
            onClick={() => onUpdate("mode", "self")}
            className={`px-4 py-2 rounded-[var(--radius-apple)] text-sm font-medium transition-all ${
              response.mode === "self"
                ? "bg-accent text-white"
                : "bg-surface text-text-secondary hover:bg-surface/80"
            }`}
          >
            {t("survey.selfTravel", lang)}
          </button>
        </div>

        {response.mode === "passenger" && cars.length > 0 && (
          <div className="mt-3">
            <p className="text-sm text-text-secondary mb-2">{t("survey.availableCars", lang)}</p>
            {cars.map(({ item, data, leg, key, label, riders, myBooking }) => {
              const available = carSeats(data) - riders.length;

              return (
                <div
                  key={key}
                  className="flex items-center justify-between py-2 border-b border-border-light"
                >
                  <div>
                    <span className="text-sm font-medium">{item.name}</span>
                    {label && <span className="text-xs text-text-secondary ml-2">{label}</span>}
                    <span className="text-xs text-text-secondary ml-2">
                      {available > 0 ? `${available} ${t("survey.freeSpots", lang)}` : t("survey.noSpots", lang)}
                    </span>
                    {leg.date && (
                      <p className="text-xs text-text-tertiary">
                        {t("common.departure", lang)}: {formatDateRu(leg.date, lang)}
                      </p>
                    )}
                    {data.fuelCost && (
                      <p className="text-xs text-text-secondary">
                        {t("common.priceLabel", lang)} – <Money value={data.fuelCost} /> ({t("common.fuelLabel", lang).toLowerCase()})
                      </p>
                    )}
                    {riders.length > 0 && (
                      <div className="flex gap-1 mt-1">
                        {riders.map((c) => (
                          <Badge key={c.id} variant="accent">{c.user.nickname}</Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  {myBooking ? (
                    <Button size="sm" variant="destructive" onClick={() => onRemoveClaim(myBooking.id)}>
                      {t("survey.cancelSeat", lang)}
                    </Button>
                  ) : available > 0 && !myDirections.has(leg.direction) ? (
                    <Button size="sm" variant="secondary" onClick={() => onClaim(item.id, leg.claimType)}>
                      {t("survey.sit", lang)}
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {response.mode === "self" && others.length > 0 && (
          <div className="mt-3">
            <p className="text-sm text-text-secondary mb-2">{t("survey.otherTransport", lang)}</p>
            {others.map(({ item, data, leg, key, label, riders, myBooking }) => {
              return (
                <div key={key} className="flex items-center justify-between py-2 border-b border-border-light">
                  <div>
                    <span className="text-sm font-medium">{item.name}</span>
                    {label && <span className="text-xs text-text-secondary ml-2">{label}</span>}
                    {data.cost && (
                      <span className="text-text-secondary text-sm ml-2">{t("common.priceLabel", lang)} – <Money value={data.cost} /></span>
                    )}
                    {data.notes && (
                      <p className="text-xs text-text-tertiary">{data.notes}</p>
                    )}
                    {riders.length > 0 && (
                      <div className="flex gap-1 mt-1">
                        {riders.map((c) => (
                          <Badge key={c.id} variant="accent">{c.user.nickname}</Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  {myBooking ? (
                    <Button size="sm" variant="destructive" onClick={() => onRemoveClaim(myBooking.id)}>
                      {t("survey.cancelSeat", lang)}
                    </Button>
                  ) : myDirections.has(leg.direction) ? null : (
                    <Button size="sm" variant="secondary" onClick={() => onClaim(item.id, leg.claimType)}>
                      {t("survey.sit", lang)}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    );
  }

  if (type === "tent") {
    return (
      <Card>
        <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
        <CardDescription>{t("survey.chooseTent", lang)}</CardDescription>
        <div className="mt-3 space-y-2">
          {block.items.map((item, _, items) => {
            const data = JSON.parse(item.data);
            // На те же ночи я уже живу в другом месте — «Занять» не показываем, как «Сесть» в транспорте.
            const busy = items.some(
              (other) =>
                other.id !== item.id &&
                other.claims.some((c) => c.claimType === "book_spot" && c.user.id === userId) &&
                staysOverlap(stayOf(JSON.parse(other.data)), stayOf(data))
            );
            const bookedSpots = item.claims.filter(
              (c) => c.claimType === "book_spot"
            ).length;
            const available = tentSpots(data) - bookedSpots;
            const myBooking = item.claims.find(
              (c) => c.claimType === "book_spot" && c.user.id === userId
            );

            return (
              <div
                key={item.id}
                className="flex items-center justify-between py-2 border-b border-border-light"
              >
                <div>
                  <span className="text-sm font-medium">{item.name}</span>
                  <span className="text-xs text-text-secondary ml-2">
                    {available > 0 ? `${available} ${t("survey.freeSpots", lang)}` : t("survey.noSpots", lang)}
                  </span>
                  <div className="flex gap-1 mt-1">
                    {item.claims
                      .filter((c) => c.claimType === "book_spot")
                      .map((c) => (
                        <Badge key={c.id} variant="accent">{c.user.nickname}</Badge>
                      ))}
                  </div>
                </div>
                {myBooking ? (
                  <Button size="sm" variant="destructive" onClick={() => onRemoveClaim(myBooking.id)}>
                    {t("survey.cancelSeat", lang)}
                  </Button>
                ) : available > 0 && !busy ? (
                  <Button size="sm" variant="secondary" onClick={() => onClaim(item.id, "book_spot")}>
                    {t("survey.take", lang)}
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>
      </Card>
    );
  }

  if (type === "equipment") {
    return (
      <Card>
        <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
        <CardDescription>{t("survey.markBring", lang)}</CardDescription>
        <div className="mt-3 space-y-2">
          {block.items.map((item) => {
            const data = JSON.parse(item.data);
            const bringClaims = item.claims.filter((c) => c.claimType === "bring");
            const myClaim = bringClaims.find((c) => c.user.id === userId);
            const someoneBringing = bringClaims.length > 0;
            const isClosed = data.itemMode !== "buy" && someoneBringing;

            return (
              <div
                key={item.id}
                className="flex items-center justify-between py-2 border-b border-border-light"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-sm font-medium ${
                        isClosed ? "line-through text-text-tertiary" : ""
                      }`}
                    >
                      {item.name}
                    </span>
                    {data.quantity && (
                      <span className="text-text-secondary text-xs">({data.quantity})</span>
                    )}
                    {data.forEveryone && (
                      <Badge variant="warning">{t("common.forAll", lang)}</Badge>
                    )}
                    {data.itemMode === "buy" && (
                      <Badge variant="accent">{t("admin.buy", lang)}</Badge>
                    )}
                  </div>
                  {data.cost !== undefined && data.cost !== "" && (
                    <p className="text-xs text-text-secondary">
                      {t("common.priceLabel", lang)} – <Money value={data.cost} />
                      {buyerLabel(participants, data.buyerUserId, data.buyerName) &&
                        ` (${buyerLabel(participants, data.buyerUserId, data.buyerName)})`}
                    </p>
                  )}
                  {bringClaims.length > 0 && (
                    <div className="flex gap-1 mt-1">
                      {bringClaims.map((c) => (
                        <Badge key={c.id} variant="success">
                          {c.user.nickname} {t("stats.brings", lang)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                {data.itemMode === "buy" && (
                  <SurveyBuyStatus blockId={block.id} item={item} participants={participants} />
                )}
                {data.itemMode !== "buy" && (
                  myClaim ? (
                    <Button size="sm" variant="destructive" onClick={() => onRemoveClaim(myClaim.id)}>
                      {t("survey.dontBring", lang)}
                    </Button>
                  ) : !someoneBringing ? (
                    <Button size="sm" variant="secondary" onClick={() => onClaim(item.id, "bring")}>
                      {t("survey.bring", lang)}
                    </Button>
                  ) : null
                )}
              </div>
            );
          })}
        </div>
      </Card>
    );
  }

  if (type === "pyrotechnics" || type === "film") {
    return (
      <Card>
        <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
        <CardDescription>{t("survey.joinFunding", lang)}</CardDescription>
        <div className="mt-3 space-y-2">
          {block.items.map((item) => {
            const data = JSON.parse(item.data);
            const myClaim = item.claims.find(
              (c) => c.claimType === "opt_in" && c.user.id === userId
            );

            return (
              <div key={item.id} className="flex items-center justify-between py-2">
                <div>
                  <span className="text-sm font-medium">{item.name}</span>
                  {data.quantity && (
                    <span className="text-text-secondary text-xs ml-2">({data.quantity})</span>
                  )}
                  {data.cost !== undefined && (
                    <span className="text-accent text-xs ml-2">{t("common.priceLabel", lang)} – <Money value={data.cost} /></span>
                  )}
                  {buyerLabel(participants, data.buyerUserId, data.buyerName) && (
                    <span className="text-text-tertiary text-xs ml-1">
                      ({buyerLabel(participants, data.buyerUserId, data.buyerName)})
                    </span>
                  )}
                </div>
                {myClaim ? (
                  <Button size="sm" variant="destructive" onClick={() => onRemoveClaim(myClaim.id)}>
                    {t("survey.leaveBtn", lang)}
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => onClaim(item.id, "opt_in")}>
                    {t("survey.joinBtn", lang)}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    );
  }

  if (type === "activities") {
    return (
      <Card>
        <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
        <CardDescription>{t("survey.plannedActivities", lang)}</CardDescription>
        <div className="mt-3 space-y-2">
          {block.items.map((item) => {
            const data = JSON.parse(item.data);
            const myClaim = item.claims.find(
              (c) => c.claimType === "opt_in" && c.user.id === userId
            );
            const participantCount = item.claims.filter(c => c.claimType === "opt_in").length;

            return (
              <div
                key={item.id}
                className="flex items-center justify-between py-2 border-b border-border-light"
              >
                <div>
                  <span className="text-sm font-medium">{item.name}</span>
                  {data.notes && (
                    <p className="text-xs text-text-tertiary">{data.notes}</p>
                  )}
                  {participantCount > 0 && (
                    <div className="flex gap-1 mt-1">
                      {item.claims.filter(c => c.claimType === "opt_in").map((c) => (
                        <Badge key={c.id} variant="accent">{c.user.nickname}</Badge>
                      ))}
                    </div>
                  )}
                </div>
                {myClaim ? (
                  <Button size="sm" variant="destructive" onClick={() => onRemoveClaim(myClaim.id)}>
                    {t("survey.notJoinBtn", lang)}
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => onClaim(item.id, "opt_in")}>
                    {t("survey.joinBtn", lang)}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    );
  }

  // Default: day_food, custom
  return (
    <Card>
      <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
      {block.items.length > 0 && (
        <div className="mt-3 space-y-1">
          {block.items.map((item) => {
            const data = JSON.parse(item.data);
            return (
              <div
                key={item.id}
                className="text-sm py-1 border-b border-border-light last:border-0"
              >
                <span className="font-medium">{item.name}</span>
                {data.quantity && (
                  <span className="text-text-secondary ml-2">— {data.quantity}</span>
                )}
                {data.cost !== undefined && data.cost !== "" && (
                  <span className="text-accent ml-2">
                    {t("common.priceLabel", lang)} – <Money value={data.cost} />
                    {buyerLabel(participants, data.buyerUserId, data.buyerName) && (
                      <span className="text-text-secondary">
                        {" "}({buyerLabel(participants, data.buyerUserId, data.buyerName)})
                      </span>
                    )}
                  </span>
                )}
                {data.source && (
                  <span className="text-text-tertiary ml-2">({data.source})</span>
                )}
                {data.notes && (
                  <p className="text-xs text-text-tertiary">{data.notes}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function AlcoholBlockSurvey({
  block,
  participants,
  response,
  onUpdate,
  onAddItem,
  alcoholOptions,
}: {
  block: BlockData;
  participants: Participants;
  response: Record<string, unknown>;
  onUpdate: (key: string, value: unknown) => void;
  onAddItem: (blockId: string, name: string, data?: Record<string, unknown>) => Promise<void>;
  alcoholOptions: { key: string; label: string }[];
}) {
  const { lang } = useLang();
  const [proposalOpen, setProposalOpen] = useState(false);
  const [proposalName, setProposalName] = useState("");
  const [proposalQty, setProposalQty] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submitProposal() {
    const name = proposalName.trim();
    if (!name || submitting) return;
    setSubmitting(true);
    const data: Record<string, unknown> = {};
    if (proposalQty.trim()) data.quantity = proposalQty.trim();
    await onAddItem(block.id, name, data);
    // Auto-select the new item in user's "only" list
    const current = (response.types as string[]) || [];
    if (!current.includes(name)) {
      onUpdate("types", [...current, name]);
    }
    setProposalName("");
    setProposalQty("");
    setProposalOpen(false);
    setSubmitting(false);
  }

  return (
    <Card>
      <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
      <CardDescription>{t("survey.whatDrink", lang)}</CardDescription>
      <div className="flex flex-wrap gap-2 mt-3">
        {alcoholOptions.map((opt) => (
          <button
            key={opt.key}
            onClick={() => {
              onUpdate("preference", opt.key);
              if (opt.key !== "only") {
                onUpdate("types", []);
              }
            }}
            className={`px-4 py-2 rounded-[var(--radius-apple)] text-sm font-medium transition-all ${
              response.preference === opt.key
                ? "bg-accent text-white"
                : "bg-surface text-text-secondary hover:bg-surface/80"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {response.preference === "only" && (
        <div className="mt-3">
          <p className="text-sm text-text-secondary mb-2">
            {t("survey.selectDrinks", lang)}
          </p>
          <div className="flex flex-wrap gap-2">
            {block.items.map((item) => {
              const data = JSON.parse(item.data);
              const selected = ((response.types as string[]) || []).includes(item.name);
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    const current = (response.types as string[]) || [];
                    onUpdate(
                      "types",
                      selected
                        ? current.filter((t) => t !== item.name)
                        : [...current, item.name]
                    );
                  }}
                  className={`px-3 py-1.5 rounded-full text-sm transition-all ${
                    selected
                      ? "bg-accent text-white"
                      : "bg-surface text-text-secondary"
                  }`}
                >
                  {item.name}
                  {data.cost !== undefined && (
                    <span className="ml-1 opacity-70">{t("common.priceLabel", lang)} – <Money value={data.cost} /></span>
                  )}
                </button>
              );
            })}
            <button
              onClick={() => setProposalOpen((v) => !v)}
              className={`px-3 py-1.5 rounded-full text-sm transition-all border border-dashed ${
                proposalOpen
                  ? "border-accent text-accent"
                  : "border-border text-text-secondary hover:border-accent hover:text-accent"
              }`}
            >
              + {t("alcohol.myProposal", lang)}
            </button>
          </div>

          {proposalOpen && (
            <div className="mt-3 p-3 bg-surface rounded-[var(--radius-apple)] space-y-2">
              <input
                value={proposalName}
                onChange={(e) => setProposalName(e.target.value)}
                placeholder={t("alcohol.proposalNamePlaceholder", lang)}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitProposal();
                  }
                  if (e.key === "Escape") {
                    setProposalOpen(false);
                    setProposalName("");
                    setProposalQty("");
                  }
                }}
                className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary placeholder:text-text-tertiary text-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
              />
              <input
                value={proposalQty}
                onChange={(e) => setProposalQty(e.target.value)}
                placeholder={t("alcohol.proposalQtyPlaceholder", lang)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitProposal();
                  }
                }}
                className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary placeholder:text-text-tertiary text-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={submitProposal}
                  disabled={!proposalName.trim() || submitting}
                >
                  {t("alcohol.proposalAdd", lang)}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setProposalOpen(false);
                    setProposalName("");
                    setProposalQty("");
                  }}
                >
                  {t("alcohol.proposalCancel", lang)}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Show cost info for "all" */}
      {response.preference === "all" && block.items.some(i => JSON.parse(i.data).cost) && (
        <div className="mt-3 space-y-1">
          {block.items.map((item) => {
            const data = JSON.parse(item.data);
            return data.cost ? (
              <p key={item.id} className="text-xs text-text-secondary">
                {item.name}: {t("common.priceLabel", lang)} – <Money value={data.cost} />
              </p>
            ) : null;
          })}
        </div>
      )}

      {block.items.length > 0 && (
        <div className="mt-4">
          <p className="text-sm text-text-secondary mb-1">{t("survey.whoBuys", lang)}</p>
          {block.items.map((item) => {
            const quantity = formatAlcoholQuantity(parseData(item.data), lang);
            return (
              <div key={item.id} className="flex items-center justify-between gap-3 py-2 border-b border-border-light last:border-0">
                <span className="text-sm min-w-0">
                  <span className="font-medium">{item.name}</span>
                  {quantity && <span className="text-text-secondary ml-2">— {quantity}</span>}
                </span>
                <SurveyBuyStatus blockId={block.id} item={item} participants={participants} />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function FoodBlockSurvey({
  block,
  participants,
}: {
  block: BlockData;
  participants: EventInfo["participants"];
}) {
  const { lang } = useLang();
  const [expanded, setExpanded] = useState(false);

  return (
    <Card>
      <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
      {block.items.length > 0 && (
        <div className="mt-3">
          <button
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-2 text-sm text-accent hover:underline"
          >
            <span>{expanded ? "▼" : "▶"}</span>
            <span>
              {expanded ? t("common.collapse", lang) : t("common.expand", lang)} (
              {block.items.length} {t("common.itemsCount", lang)})
            </span>
          </button>
          {expanded && (
            <div className="mt-2 space-y-1">
              {block.items.map((item) => {
                const data = JSON.parse(item.data);
                return (
                  <div
                    key={item.id}
                    className="text-sm py-1 border-b border-border-light last:border-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                    <span className="font-medium">{item.name}</span>
                    {data.quantity && (
                      <span className="text-text-secondary ml-2">— {data.quantity}</span>
                    )}
                    {data.cost !== undefined && data.cost !== "" && (
                      <span className="text-accent ml-2">
                        {t("common.priceLabel", lang)} – <Money value={data.cost} />
                        {buyerLabel(participants, data.buyerUserId, data.buyerName) && (
                          <span className="text-text-secondary">
                            {" "}({buyerLabel(participants, data.buyerUserId, data.buyerName)})
                          </span>
                        )}
                      </span>
                    )}
                    {data.source && (
                      <span className="text-text-tertiary ml-2">({data.source})</span>
                    )}
                    {data.notes && (
                      <p className="text-xs text-text-tertiary">{data.notes}</p>
                    )}
                    </div>
                    <SurveyBuyStatus blockId={block.id} item={item} participants={participants} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

    </Card>
  );
}

function MenuBlockSurvey({
  block,
  allBlocks,
  participants,
  createdBy,
  userId,
  onAddItem,
  onDeleteItem,
}: {
  block: BlockData;
  allBlocks: BlockData[];
  participants: EventInfo["participants"];
  createdBy: string | null;
  userId: string;
  onAddItem: (blockId: string, name: string, data?: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => void;
}) {
  const { lang } = useLang();
  const [expanded, setExpanded] = useState(false);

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
  const nicknameByUserId = new Map<string, string>();
  for (const p of participants) nicknameByUserId.set(p.user.id, p.user.nickname);

  return (
    <Card>
      <div className="flex items-center justify-between">
        <CardTitle>{blockTitle(block.type, block.title, lang)}</CardTitle>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? t("menu.collapse", lang) : t("menu.expand", lang)}
        </Button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-4">
          {totalDays === 0 ? (
            <p className="text-sm text-text-tertiary">
              {t("menu.noDates", lang)}
            </p>
          ) : (
            dates.map((date, dayIndex) => {
              const meals = getAvailableMeals(
                startTime,
                endTime,
                dayIndex,
                totalDays
              );
              return (
                <div
                  key={dayIndex}
                  className="border border-border rounded-[var(--radius-apple)] p-3"
                >
                  <div className="text-sm font-medium mb-2">
                    {formatDateRu(date, lang)}
                  </div>
                  <div className="space-y-3">
                    {meals.map((meal) => (
                      <MealCell
                        key={meal}
                        meal={meal}
                        items={itemsByCell.get(`${dayIndex}:${meal}`) || []}
                        onAdd={(name) =>
                          onAddItem(block.id, name, { dayIndex, meal })
                        }
                        onDelete={onDeleteItem}
                        lang={lang}
                        adminMode={false}
                        currentUserId={userId}
                        nicknameByUserId={nicknameByUserId}
                        adminUserId={createdBy}
                      />
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </Card>
  );
}
