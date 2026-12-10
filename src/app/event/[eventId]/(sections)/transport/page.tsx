"use client";

import { Fragment, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useEventDetails, useMoney, useCurrency } from "@/components/event/EventContext";
import {
  ActionRow,
  EditRow,
  EmptyCard,
  ErrorText,
  Group,
  GroupLabel,
  ItemCard,
  NoticeBar,
  Pill,
  PillSelect,
  Row,
  SectionHeader,
} from "@/components/event/Section";
import { PersonField, TextAreaField, TextField, FieldRow } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { TemplatePicker, useDirectory, type TemplatePreset } from "@/components/event/TemplatePicker";
import { transportSummary, type TransportTemplateData } from "@/lib/template-summary";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { plural, t, useLang, type TranslationKey } from "@/lib/i18n";
import { formatDateRange } from "@/lib/overview";
import { legOf, legsOverlap } from "@/lib/seats";
import { buildTransport, TRANSPORT_TYPES, transportType, vehicles, type TransportType, type Vehicle } from "@/lib/transport";
import { eventApi, parseJson, saveMyResponse } from "@/lib/event-api";
import { compact, numText, payerId, str, toNumber, withPayer } from "@/lib/items";

type Lang = "ru" | "en";

const dateText = (date: string, lang: Lang) => (date ? formatDateRange(date, date, lang) : "");
const joined = (...parts: string[]) => parts.filter(Boolean).join(" · ");
const whenText = (date: string, time: string, lang: Lang) => [dateText(date, lang), time].filter(Boolean).join(", ");
const route = (v: Vehicle) => [v.from, v.to].filter(Boolean).join(" → ");
const kindLabel = (type: TransportType, lang: Lang) => t(`transport.kind.${type}` as TranslationKey, lang);

// Старые поля: направление, обратная дорога и бензин (миграция 20261210100000_transport_legs
// разложила их по отдельным переездам) — при сохранении убираем, если вдруг остались.
const LEGACY_KEYS = [
  "direction",
  "backDate",
  "backTime",
  "backPlace",
  "fuelCost",
  "fuelBuyerUserId",
  "fuelBuyerName",
  "sharedFuel",
  "driverPays",
];

export default function TransportPage() {
  const fmt = useMoney();
  const { lang } = useLang();
  const { event } = useEventDetails();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState("");
  const [sheet, setSheet] = useState<{ vehicle?: Vehicle; preset?: TemplatePreset; key: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const directory = useDirectory<TransportTemplateData>("/api/transport-templates", editing);
  const actions = useItemActions();
  const title = t("section.transport", lang);
  if (!event) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "transport");
  const openSheet = (next: { vehicle?: Vehicle; preset?: TemplatePreset }) => {
    actions.setError("");
    setSheet({ ...next, key: Date.now() });
  };
  const sheetEl = sheet && block && (
    <VehicleSheet
      key={sheet.key}
      vehicle={sheet.vehicle}
      preset={sheet.preset}
      participants={event.participants}
      lang={lang}
      saving={actions.saving}
      error={actions.error}
      onClose={() => {
        setSheet(null);
        actions.setError("");
      }}
      onSave={async (name, data) => {
        if (await actions.save(block.id, sheet.vehicle?.id, name, data)) setSheet(null);
      }}
      onAddBack={(preset) => openSheet({ preset })}
    />
  );

  if (editing) {
    const all = vehicles(event);
    return (
      <>
        <SectionHeader
          title={title}
          editing
          onFromTemplate={block && directory?.length ? () => setPicking(true) : undefined}
          onAdd={block ? () => openSheet({}) : undefined}
          onDone={() => setEditing(false)}
        />
        {!sheet && actions.error && <ErrorText>{actions.error}</ErrorText>}
        {all.length > 0 ? (
          <Group label={`${t("transport.legs", lang)} · ${all.length}`}>
            {all.map((v) => (
              <EditRow
                key={v.id}
                label={v.name}
                sub={editSummary(v, lang, fmt)}
                onEdit={() => openSheet({ vehicle: v })}
                onDelete={() => block && actions.remove(block.id, v.id, v.name)}
              />
            ))}
          </Group>
        ) : (
          <EmptyCard>{t("transport.empty", lang)}</EmptyCard>
        )}
        {sheetEl}
        {picking && directory && (
          <TemplatePicker
            items={directory}
            subtitle={(x) => transportSummary(x, lang)}
            onClose={() => setPicking(false)}
            onPick={(x) => {
              setPicking(false);
              const data = { transportType: x.kind === "other" ? "other" : "car", totalSeats: x.seats, notes: x.notes ?? "" };
              openSheet({ preset: { name: x.name, data } });
            }}
          />
        )}
      </>
    );
  }

  const view = buildTransport(event, date);
  const missing = view.withoutSeat.reduce((s, g) => s + g.names.length, 0);
  const me = user?.userId ?? "";
  const myParticipant = event.participants.find((p) => p.userId === me);
  const myAnswer = block && myParticipant?.surveyResponses.find((r) => r.blockId === block.id);
  const myResponse = parseJson(myAnswer?.response);
  const iGoMyself = myResponse.mode === "self";
  const myLegs = vehicles(event).filter((v) => v.passengers.some((p) => p.id === me));
  const canGoMyself = !!myParticipant && myParticipant.attending !== "no" && (!myLegs.length || iGoMyself);
  const pill = "flex-none px-3.5 py-1 rounded-full text-[13px] font-semibold disabled:opacity-40";
  // В это время я уже еду другим транспортом: сюда — только после «Не поеду» там.
  const busyWith = (v: Vehicle) => myLegs.find((m) => m.id !== v.id && legsOverlap(m, v));

  // «Поеду» / «Не поеду». Кто платит за машину, записывается сам, как все.
  function seatButton(v: Vehicle) {
    if (!event) return null;
    const mine = v.passengers.find((p) => p.id === me);
    if (mine) {
      return (
        <button
          type="button"
          onClick={() => actions.run(() => eventApi.unclaim(event.id, mine.claimId))}
          className={`${pill} bg-border-light text-text-primary`}
        >
          {t("transport.leave", lang)}
        </button>
      );
    }
    const full = v.seats > 0 && v.taken >= v.seats;
    return (
      <button
        type="button"
        disabled={full || !!busyWith(v)}
        onClick={() => actions.run(() => eventApi.claim(event.id, v.id, "book_seat"))}
        className={`${pill} bg-accent-soft text-accent`}
      >
        {full ? t("transport.full", lang) : t("transport.join", lang)}
      </button>
    );
  }

  // «Доберусь сам» — тот же ответ, что «Своим ходом» в опроснике.
  async function toggleMyself() {
    if (!event || !block) return;
    const response = { ...myResponse, mode: iGoMyself ? "passenger" : "self" };
    await actions.run(async () => {
      const res = await saveMyResponse(event.id, block.id, response, myAnswer?.version ?? 0);
      return res.ok ? { ok: true } : { ok: false, error: res.current ? t("section.conflict", lang) : res.error };
    });
  }

  const riders = (v: Vehicle) => v.passengers.map((p) => p.nickname).join(", ") || t("transport.nobodyYet", lang);
  const price = (v: Vehicle) =>
    v.cost
      ? joined(
          v.payerName ? `${fmt(v.cost)}, ${t("transport.paidBy", lang)} ${v.payerName}` : fmt(v.cost),
          v.taken ? `${fmt(v.cost / v.taken)} ${t("transport.perPerson", lang)}` : ""
        )
      : "";

  return (
    <>
      <SectionHeader title={title} onEdit={() => setEditing(true)} />
      {view.dates.length > 0 && (
        <div className="-mt-1">
          <PillSelect
            label={t("transport.departure", lang)}
            value={view.dates.includes(date) ? date : ""}
            onChange={setDate}
            options={[
              { value: "", label: t("transport.allDepartures", lang) },
              ...view.dates.map((d) => ({ value: d, label: dateText(d, lang) })),
            ]}
          />
        </div>
      )}
      {actions.error && <ErrorText>{actions.error}</ErrorText>}

      {missing > 0 && (
        <NoticeBar title={`${t("transport.noSeat", lang)} · ${missing}`}>
          {view.withoutSeat
            .map((g) => (g.date ? `${dateText(g.date, lang)}: ${g.names.join(", ")}` : g.names.join(", ")))
            .join("; ")}
        </NoticeBar>
      )}

      {view.days.map(({ date: day, legs }) => (
        <Fragment key={day || "none"}>
          <GroupLabel>{day ? dateText(day, lang) : t("transport.noDate", lang)}</GroupLabel>
          {legs.map((v) => {
            const full = v.seats > 0 && v.taken >= v.seats;
            const busy = v.passengers.some((p) => p.id === me) ? undefined : busyWith(v);
            const arrival = whenText(v.arrivalDate, v.arrivalTime, lang);
            return (
              <ItemCard
                key={v.id}
                title={v.name}
                sub={kindLabel(v.type, lang)}
                fade
                badge={
                  v.seats > 0 && (
                    <Pill tone={full ? "positive" : "neutral"}>
                      {`${v.taken}/${v.seats}`}
                      {full && ` · ${t("transport.full", lang)}`}
                    </Pill>
                  )
                }
              >
                {route(v) && <Row label={t("transport.route", lang)}>{route(v)}</Row>}
                <Row label={t("transport.departure", lang)}>{whenText(v.date, v.time, lang) || "—"}</Row>
                {arrival && <Row label={t("transport.arrival", lang)}>{arrival}</Row>}
                <ActionRow label={t("transport.riding", lang)} sub={riders(v)}>
                  {seatButton(v)}
                </ActionRow>
                {busy && (
                  <p className="ml-5 pr-5 pb-2.5 text-[13px] text-text-secondary">
                    {t("transport.busy", lang).replace("{name}", busy.name)}
                  </p>
                )}
                {price(v) && <Row label={t("transport.price", lang)}>{price(v)}</Row>}
                {v.notes && <Row label={t("transport.notes", lang)}>{v.notes}</Row>}
              </ItemCard>
            );
          })}
        </Fragment>
      ))}

      {view.days.length === 0 && <EmptyCard>{t("transport.empty", lang)}</EmptyCard>}

      {(view.ownWay.length > 0 || canGoMyself) && (
        <Group label={`${t("transport.ownWay", lang)} · ${view.ownWay.length}`}>
          <ActionRow label={t("transport.byThemselves", lang)} sub={view.ownWay.join(", ") || t("transport.nobodyYet", lang)}>
            {canGoMyself && (
              <button
                type="button"
                onClick={toggleMyself}
                className={`${pill} ${iGoMyself ? "bg-border-light text-text-primary" : "bg-accent-soft text-accent"}`}
              >
                {t(iGoMyself ? "transport.notMyself" : "transport.myself", lang)}
              </button>
            )}
          </ActionRow>
        </Group>
      )}
    </>
  );
}

function editSummary(v: Vehicle, lang: Lang, fmt: (n: number) => string): string {
  return joined(
    kindLabel(v.type, lang),
    route(v),
    whenText(v.date, v.time, lang),
    v.seats ? plural(v.seats, lang, ["место", "места", "мест"], ["seat", "seats"]) : "",
    v.cost ? fmt(v.cost) : ""
  );
}

function VehicleSheet({
  vehicle,
  preset,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
  onAddBack,
}: {
  vehicle?: Vehicle;
  preset?: TemplatePreset;
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
  onAddBack: (preset: TemplatePreset) => void;
}) {
  const currency = useCurrency();
  const initial = vehicle?.data ?? preset?.data ?? {};
  const [type, setType] = useState<TransportType>(initial.transportType ? transportType(initial) : "car");
  const [name, setName] = useState(vehicle?.name ?? preset?.name ?? "");
  const [seats, setSeats] = useState(numText(initial.totalSeats));
  const [from, setFrom] = useState(str(initial.startPlace));
  const [to, setTo] = useState(str(initial.toPlace));
  const [date, setDate] = useState(str(initial.departureDate));
  const [time, setTime] = useState(str(initial.startTime));
  const [arrivalDate, setArrivalDate] = useState(str(initial.arrivalDate));
  const [arrivalTime, setArrivalTime] = useState(str(initial.arrivalTime));
  const [cost, setCost] = useState(numText(initial.cost));
  const [payer, setPayer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [notes, setNotes] = useState(str(initial.notes));
  const [localError, setLocalError] = useState("");
  const isCar = type === "car";

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    if (!date) {
      setLocalError(t("transport.dayRequired", lang));
      return;
    }
    const leg = legOf({ departureDate: date, startTime: time, arrivalDate, arrivalTime });
    if (`${leg.arrivalDate || leg.date}T${leg.arrivalTime || "24:00"}` < `${leg.date}T${leg.time || "00:00"}`) {
      setLocalError(t("transport.arrivalBefore", lang));
      return;
    }
    const seatCount = toNumber(seats);
    const data: Record<string, unknown> = withPayer(
      {
        ...initial,
        transportType: type,
        totalSeats: seatCount ? Math.round(seatCount) : undefined,
        startPlace: from.trim(),
        toPlace: to.trim(),
        departureDate: date,
        startTime: time,
        arrivalDate,
        arrivalTime,
        cost: toNumber(cost) || undefined,
        notes: notes.trim(),
      },
      participants,
      payer,
      "buyerUserId",
      "buyerName",
      initial
    );
    for (const k of LEGACY_KEYS) delete data[k];
    onSave(name.trim(), compact(data));
  }

  // Обратный переезд: тот же транспорт, откуда и куда — наоборот; дату, время и цену вводят заново.
  function addBack() {
    const seatCount = toNumber(seats);
    onAddBack({
      name: name.trim(),
      data: compact({
        transportType: type,
        totalSeats: seatCount ? Math.round(seatCount) : undefined,
        startPlace: to.trim(),
        toPlace: from.trim(),
        notes: notes.trim(),
      }),
    });
  }

  return (
    <Sheet
      title={vehicle ? name || vehicle.name : t("transport.new", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={vehicle ? t("section.save", lang) : t("section.add", lang)}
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
            value={type}
            onChange={setType}
            options={TRANSPORT_TYPES.map((k) => ({ value: k, label: kindLabel(k, lang) }))}
          />
        </FieldRow>
        <TextField label={t("transport.name", lang)} value={name} onChange={setName} placeholder={t("transport.namePlaceholder", lang)} autoFocus={!vehicle && !preset} />
        <TextField
          label={t("transport.seats", lang)}
          type="number"
          value={seats}
          onChange={setSeats}
          placeholder={isCar ? "4" : t("transport.seatsAny", lang)}
        />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("transport.from", lang)} value={from} onChange={setFrom} placeholder={t("transport.fromHint", lang)} />
        <TextField label={t("transport.to", lang)} value={to} onChange={setTo} placeholder={t("transport.toHint", lang)} />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("transport.day", lang)} type="date" value={date} onChange={setDate} />
        <TextField label={t("transport.startTime", lang)} type="time" value={time} onChange={setTime} />
        <TextField label={t("transport.arrivalDay", lang)} type="date" value={arrivalDate} onChange={setArrivalDate} />
        <TextField label={t("transport.arrivalTime", lang)} type="time" value={arrivalTime} onChange={setArrivalTime} />
      </SheetGroup>
      <SheetGroup label={t("transport.priceHint", lang)}>
        <TextField label={t("transport.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} />
        <PersonField
          label={t("transport.whoPaid", lang)}
          value={payer}
          onChange={setPayer}
          participants={participants}
          emptyLabel={t("section.nobody", lang)}
        />
      </SheetGroup>
      <SheetGroup label={t("transport.notes", lang)}>
        <TextAreaField label={t("transport.notes", lang)} value={notes} onChange={setNotes} rows={2} placeholder={t("transport.notesHint", lang)} />
      </SheetGroup>
      {vehicle && (
        <SheetGroup>
          <SheetRow className="py-0">
            <button type="button" onClick={addBack} className="w-full h-11 text-[15px] text-accent">
              {t("transport.addBack", lang)}
            </button>
          </SheetRow>
        </SheetGroup>
      )}
    </Sheet>
  );
}
