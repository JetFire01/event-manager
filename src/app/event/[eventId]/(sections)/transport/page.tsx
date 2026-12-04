"use client";

import { useState } from "react";
import { EventParticipant, useEventDetails } from "@/components/event/EventContext";
import {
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
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { plural, t, useLang } from "@/lib/i18n";
import { formatAmount, formatDateRange } from "@/lib/overview";
import { buildTransport, Direction, transportItems, Vehicle } from "@/lib/transport";
import { compact, num, numText, payerId, payerName, str, toNumber, withPayer } from "@/lib/items";

type Lang = "ru" | "en";

const dateText = (date: string, lang: Lang) => (date ? formatDateRange(date, date, lang) : "");
const joined = (...parts: string[]) => parts.filter(Boolean).join(" · ");
const when = (v: Vehicle, lang: Lang) => [dateText(v.date, lang), v.time].filter(Boolean).join(", ");
const backWhen = (v: Vehicle, lang: Lang) =>
  [dateText(str(v.data.backDate), lang), str(v.data.backTime)].filter(Boolean).join(", ");

export default function TransportPage() {
  const { lang } = useLang();
  const { event } = useEventDetails();
  const [editing, setEditing] = useState(false);
  const [direction, setDirection] = useState<Direction>("there");
  const [date, setDate] = useState("");
  const [sheet, setSheet] = useState<{ vehicle?: Vehicle } | null>(null);
  const actions = useItemActions();
  const title = t("section.transport", lang);
  if (!event) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "transport");
  const sheetEl = sheet && block && (
    <VehicleSheet
      key={sheet.vehicle?.id ?? "new"}
      vehicle={sheet.vehicle}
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
    />
  );

  if (editing) {
    const all = transportItems(event);
    const list = (items: Vehicle[]) =>
      items.map((v) => (
        <EditRow
          key={v.id}
          label={v.name}
          sub={editSummary(v, lang, event.participants)}
          onEdit={() => {
            actions.setError("");
            setSheet({ vehicle: v });
          }}
          onDelete={() => block && actions.remove(block.id, v.id, v.name)}
        />
      ));
    const cars = all.filter((v) => v.isCar);
    const others = all.filter((v) => !v.isCar);
    return (
      <>
        <SectionHeader
          title={title}
          editing
          onAdd={block ? () => setSheet({}) : undefined}
          onDone={() => setEditing(false)}
        />
        {!sheet && actions.error && <ErrorText>{actions.error}</ErrorText>}
        {cars.length > 0 && <Group label={`${t("transport.cars", lang)} · ${cars.length}`}>{list(cars)}</Group>}
        {others.length > 0 && (
          <Group label={`${t("transport.others", lang)} · ${others.length}`}>{list(others)}</Group>
        )}
        {all.length === 0 && <EmptyCard>{t("transport.empty", lang)}</EmptyCard>}
        {sheetEl}
      </>
    );
  }

  const view = buildTransport(event, direction, date);
  const missing = view.withoutSeat.reduce((s, g) => s + g.names.length, 0);
  const ownWayCount = view.others.reduce((s, v) => s + v.passengers.length, 0) + view.ownWay.length;

  return (
    <>
      <SectionHeader title={title} onEdit={() => setEditing(true)} />
      <div className="flex flex-wrap items-center justify-between gap-3 -mt-1">
        <PillSelect
          label={t("transport.departure", lang)}
          value={view.dates.includes(date) ? date : ""}
          onChange={setDate}
          options={[
            { value: "", label: t("transport.allDepartures", lang) },
            ...view.dates.map((d) => ({ value: d, label: dateText(d, lang) })),
          ]}
        />
        <Segmented
          size="sm"
          label={t("transport.direction", lang)}
          value={direction}
          onChange={(d) => {
            setDirection(d);
            setDate("");
          }}
          options={[
            { value: "there", label: t("transport.there", lang) },
            { value: "back", label: t("transport.back", lang) },
          ]}
        />
      </div>

      {missing > 0 && (
        <NoticeBar title={`${t("transport.noSeat", lang)} · ${missing}`}>
          {view.withoutSeat
            .map((g) => (g.date ? `${dateText(g.date, lang)}: ${g.names.join(", ")}` : g.names.join(", ")))
            .join("; ")}
        </NoticeBar>
      )}

      {view.cars.length > 0 && <GroupLabel>{`${t("transport.cars", lang)} · ${view.cars.length}`}</GroupLabel>}
      {view.cars.map((v) => {
        const full = v.taken >= v.seats;
        return (
          <ItemCard
            key={v.id}
            title={v.name}
            badge={
              <Pill tone={full ? "positive" : "neutral"}>
                {`${v.taken}/${v.seats}`}
                {full && ` · ${t("transport.full", lang)}`}
              </Pill>
            }
          >
            <Row label={t("transport.start", lang)}>{joined(v.place, when(v, lang)) || "—"}</Row>
            {v.driverName && <Row label={t("transport.driver", lang)}>{v.driverName}</Row>}
            <Row label={t("transport.riding", lang)}>
              {v.passengers.map((p) => p.nickname).join(", ") || t("transport.nobodyYet", lang)}
            </Row>
            {v.notes && <Row label={t("transport.notes", lang)}>{v.notes}</Row>}
          </ItemCard>
        );
      })}

      {ownWayCount > 0 && (
        <Group label={`${t("transport.ownWay", lang)} · ${ownWayCount}`}>
          {view.others.map((v) => (
            <Row key={v.id} label={[v.name, when(v, lang)].filter(Boolean).join(", ")} sub={v.notes || undefined}>
              {v.passengers.map((p) => p.nickname).join(", ") || "—"}
            </Row>
          ))}
          {view.ownWay.length > 0 && <Row label={t("transport.byThemselves", lang)}>{view.ownWay.join(", ")}</Row>}
        </Group>
      )}

      {view.cars.length === 0 && ownWayCount === 0 && missing === 0 && (
        <EmptyCard>{t("transport.empty", lang)}</EmptyCard>
      )}
    </>
  );
}

function editSummary(v: Vehicle, lang: Lang, participants: EventParticipant[]): string {
  const parts: string[] = [];
  if (v.roundTrip) parts.push(t("transport.both", lang).toLowerCase());
  else if (v.direction === "back") parts.push(t("transport.back", lang).toLowerCase());
  if (v.isCar) parts.push(plural(v.seats, lang, ["место", "места", "мест"], ["seat", "seats"]));
  parts.push(when(v, lang));
  if (v.roundTrip && backWhen(v, lang)) parts.push(`${t("transport.back", lang).toLowerCase()} ${backWhen(v, lang)}`);
  if (v.isCar) {
    const fuel = num(v.data.fuelCost);
    const payer = payerName(participants, v.data.fuelBuyerUserId, v.data.fuelBuyerName);
    if (fuel) parts.push(`${t("transport.fuel", lang).toLowerCase()} ${formatAmount(fuel)}${payer ? `, ${t("transport.paidBy", lang)} ${payer}` : ""}`);
  } else if (num(v.data.cost)) {
    parts.push(formatAmount(num(v.data.cost)));
  }
  return parts.filter(Boolean).join(" · ");
}

function VehicleSheet({
  vehicle,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  vehicle?: Vehicle;
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const initial = vehicle?.data ?? {};
  const [isCar, setIsCar] = useState(vehicle ? vehicle.isCar : true);
  const [direction, setDirection] = useState<Direction | "both">(
    vehicle?.roundTrip ? "both" : (vehicle?.direction ?? "there")
  );
  const [name, setName] = useState(vehicle?.name ?? "");
  const [seats, setSeats] = useState(numText(initial.totalSeats));
  const [date, setDate] = useState(str(initial.departureDate));
  const [place, setPlace] = useState(str(initial.startPlace));
  const [time, setTime] = useState(str(initial.startTime));
  const [fuel, setFuel] = useState(numText(initial.fuelCost));
  const [payer, setPayer] = useState(payerId(participants, initial.fuelBuyerUserId, initial.fuelBuyerName));
  const [backDate, setBackDate] = useState(str(initial.backDate));
  const [backPlace, setBackPlace] = useState(str(initial.backPlace));
  const [backTime, setBackTime] = useState(str(initial.backTime));
  const [notes, setNotes] = useState(str(initial.notes));
  const [localError, setLocalError] = useState("");

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    let data: Record<string, unknown> = {
      ...initial,
      transportType: isCar ? "car" : "other",
      direction,
      departureDate: date,
      startPlace: place.trim(),
      startTime: time,
      notes: notes.trim(),
    };
    // Цена билета «другого транспорта» в расчёт не входит (каждый платит сам) — её не трогаем.
    // sharedFuel и driverPays — старые настройки бензина, теперь не используются.
    for (const k of ["totalSeats", "fuelCost", "sharedFuel", "driverPays", "backDate", "backPlace", "backTime"]) {
      delete data[k];
    }
    if (direction === "both") {
      data = { ...data, backDate, backPlace: backPlace.trim(), backTime };
    }
    if (isCar) {
      data = withPayer(
        { ...data, totalSeats: toNumber(seats) && Math.round(toNumber(seats)!), fuelCost: toNumber(fuel) },
        participants,
        payer,
        "fuelBuyerUserId",
        "fuelBuyerName",
        initial
      );
    } else {
      delete data.fuelBuyerUserId;
      delete data.fuelBuyerName;
    }
    onSave(name.trim(), compact(data));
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
            value={isCar ? "car" : "other"}
            onChange={(v) => setIsCar(v === "car")}
            options={[
              { value: "car", label: t("transport.car", lang) },
              { value: "other", label: t("transport.busTrain", lang) },
            ]}
          />
        </FieldRow>
        <FieldRow label={t("transport.direction", lang)}>
          <Segmented
            size="sm"
            label={t("transport.direction", lang)}
            value={direction}
            onChange={setDirection}
            options={[
              { value: "there", label: t("transport.there", lang) },
              { value: "back", label: t("transport.back", lang) },
              { value: "both", label: t("transport.both", lang) },
            ]}
          />
        </FieldRow>
        <TextField label={t("transport.name", lang)} value={name} onChange={setName} placeholder={t("transport.namePlaceholder", lang)} autoFocus={!vehicle} />
        {isCar && <TextField label={t("transport.seats", lang)} type="number" value={seats} onChange={setSeats} placeholder="4" />}
        <TextField label={t("transport.day", lang)} type="date" value={date} onChange={setDate} />
        <TextField label={t("transport.startPlace", lang)} value={place} onChange={setPlace} placeholder={t("transport.startPlaceHint", lang)} />
        <TextField label={t("transport.startTime", lang)} type="time" value={time} onChange={setTime} />
      </SheetGroup>
      {direction === "both" && (
        <SheetGroup label={t("transport.backWay", lang)}>
          <TextField label={t("transport.day", lang)} type="date" value={backDate} onChange={setBackDate} />
          <TextField label={t("transport.startPlace", lang)} value={backPlace} onChange={setBackPlace} />
          <TextField label={t("transport.startTime", lang)} type="time" value={backTime} onChange={setBackTime} />
        </SheetGroup>
      )}
      {isCar && (
        <SheetGroup label={t(direction === "both" ? "transport.fuelHintBoth" : "transport.fuelHint", lang)}>
          <TextField label={t("transport.fuelSum", lang)} type="number" value={fuel} onChange={setFuel} placeholder="0" />
          <PersonField
            label={t("transport.whoPaid", lang)}
            value={payer}
            onChange={setPayer}
            participants={participants}
            emptyLabel={t("section.nobody", lang)}
          />
        </SheetGroup>
      )}
      <SheetGroup label={t("transport.notes", lang)}>
        <TextAreaField label={t("transport.notes", lang)} value={notes} onChange={setNotes} rows={2} placeholder={t("transport.notesHint", lang)} />
      </SheetGroup>
    </Sheet>
  );
}
