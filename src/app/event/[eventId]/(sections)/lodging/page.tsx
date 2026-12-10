"use client";

import { Fragment, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useCurrency, useEventDetails, useMoney } from "@/components/event/EventContext";
import {
  ActionRow,
  Card,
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
import { FieldRow, PersonField, TextField } from "@/components/event/Fields";
import { Segmented } from "@/components/ui/Segmented";
import { useItemActions } from "@/components/event/useItemActions";
import { TemplatePicker, useDirectory, type TemplatePreset as Preset } from "@/components/event/TemplatePicker";
import { lodgingSummary, type LodgingTemplateData } from "@/lib/template-summary";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { plural, t, useLang, type TranslationKey } from "@/lib/i18n";
import { formatDateRange } from "@/lib/overview";
import { addDays } from "@/lib/presence";
import { buildLodging, LODGING_KINDS, LodgingKind, lodgingKind, Night, stayOf, staysOverlap, Tent, tents } from "@/lib/lodging";
import { eventApi } from "@/lib/event-api";
import { compact, numText, payerId, payerName, str, toNumber, withPayer } from "@/lib/items";

type Lang = "ru" | "en";

const spotsText = (n: number, lang: Lang) => plural(n, lang, ["место", "места", "мест"], ["spot", "spots"]);
const nightText = (date: string, lang: Lang) => formatDateRange(date, addDays(date, 1), lang);
const dateText = (date: string, lang: Lang) => (date ? formatDateRange(date, date, lang) : "");
const whenText = (date: string, time: string, lang: Lang) => [dateText(date, lang), time].filter(Boolean).join(", ");
// Период «заселение~выселение» для фильтра «Даты»: «6–9 июля», «с 6 июля» → «6 июля», «– 9 июля».
const periodText = (period: string, lang: Lang) => {
  const [from, to] = period.split("~");
  if (from && to) return formatDateRange(from, to, lang);
  return from ? dateText(from, lang) : `– ${dateText(to, lang)}`;
};
const GROUP_KEYS: Record<LodgingKind, TranslationKey> = {
  tent: "lodging.tents",
  hotel: "lodging.hotels",
  apartment: "lodging.apartments",
};
const byKind = (list: Tent[]) =>
  LODGING_KINDS.map((kind) => ({ kind, items: list.filter((x) => x.kind === kind) })).filter((g) => g.items.length);
// Просмотр: ночлеги по периодам проживания («1–7 июня», по дате заселения), внутри — по типам. Ночлеги без
// дат — в конце, «Без дат»; если дат нет ни у одного, заголовка с датами нет совсем.
const byPeriod = (list: Tent[]) => {
  const periods = [...new Set(list.map((x) => x.period))].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b)));
  return periods.map((period) => ({ period, items: list.filter((x) => x.period === period) }));
};

export default function LodgingPage() {
  const { lang } = useLang();
  const { event } = useEventDetails();
  const fmt = useMoney();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [period, setPeriod] = useState("");
  const [sheet, setSheet] = useState<{ tent?: Tent; preset?: Preset } | null>(null);
  const [picking, setPicking] = useState(false);
  const directory = useDirectory<LodgingTemplateData>("/api/lodging-templates", editing);
  const actions = useItemActions();
  const title = t("section.lodging", lang);
  if (!event) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "tent");
  const sheetEl = sheet && block && (
    <TentSheet
      key={sheet.tent?.id ?? "new"}
      tent={sheet.tent}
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
        if (await actions.save(block.id, sheet.tent?.id, name, data)) setSheet(null);
      }}
    />
  );

  if (editing) {
    const list = tents(event);
    return (
      <>
        <SectionHeader
          title={title}
          editing
          onFromTemplate={block && directory?.length ? () => setPicking(true) : undefined}
          onAdd={block ? () => setSheet({}) : undefined}
          onDone={() => setEditing(false)}
        />
        {!sheet && actions.error && <ErrorText>{actions.error}</ErrorText>}
        {list.length > 0 ? (
          byKind(list).map(({ kind, items }) => (
            <Group
              key={kind}
              label={`${t(GROUP_KEYS[kind], lang)} · ${items.length} · ${spotsText(
                items.reduce((s, x) => s + x.spots, 0),
                lang
              )}`}
            >
              {items.map((tent) => (
                <EditRow
                  key={tent.id}
                  label={tent.name}
                  sub={[spotsText(tent.spots, lang), tent.period && periodText(tent.period, lang), tent.notes]
                    .filter(Boolean)
                    .join(" · ")}
                  onEdit={() => {
                    actions.setError("");
                    setSheet({ tent });
                  }}
                  onDelete={() => block && actions.remove(block.id, tent.id, tent.name)}
                />
              ))}
            </Group>
          ))
        ) : (
          <EmptyCard>{t("lodging.empty", lang)}</EmptyCard>
        )}
        {sheetEl}
        {picking && directory && (
          <TemplatePicker
            items={directory}
            subtitle={(x) => lodgingSummary(x, lang)}
            onClose={() => setPicking(false)}
            onPick={(x) => {
              setPicking(false);
              actions.setError("");
              // Цена из шаблона не переносится (решение владельца): её вводят в тусовке.
              setSheet({ preset: { name: x.name, data: { totalSeats: x.seats, notes: x.notes ?? "" } } });
            }}
          />
        )}
      </>
    );
  }

  const view = buildLodging(event);
  const people = (n: number) => plural(n, lang, ["человек", "человека", "человек"], ["person", "people"]);
  const selected = view.periods.includes(period) ? period : "";
  const shown = selected ? view.tents.filter((x) => x.period === selected) : view.tents;
  // Для подсказки «не хватает» — ночь, где не хватает больше всего мест.
  const worst = view.short.reduce<Night | null>((w, n) => (!w || n.people - n.spots > w.people - w.spots ? n : w), null);
  // Где я живу. В другом ночлеге на те же ночи — только после «Не живу» здесь (как в «Транспорте»).
  const me = user?.userId ?? "";
  const myStays = view.tents.filter((x) => x.people.some((p) => p.id === me));
  const pill = "flex-none px-3.5 py-1 rounded-full text-[13px] font-semibold disabled:opacity-40";

  function stayButton(tent: Tent) {
    if (!event) return null;
    const mine = tent.people.find((p) => p.id === me);
    if (mine) {
      return (
        <button
          type="button"
          onClick={() => actions.run(() => eventApi.unclaim(event.id, mine.claimId))}
          className={`${pill} bg-border-light text-text-primary`}
        >
          {t("lodging.leave", lang)}
        </button>
      );
    }
    const full = tent.people.length >= tent.spots;
    const busy = myStays.some((x) => staysOverlap(stayOf(x.data), stayOf(tent.data)));
    return (
      <button
        type="button"
        disabled={full || busy}
        onClick={() => actions.run(() => eventApi.claim(event.id, tent.id, "book_spot"))}
        className={`${pill} bg-accent-soft text-accent`}
      >
        {full ? t("transport.full", lang) : t("lodging.join", lang)}
      </button>
    );
  }

  return (
    <>
      <SectionHeader title={title} onEdit={() => setEditing(true)} />
      {view.tents.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 -mt-1">
          <PillSelect
            label={t("lodging.dates", lang)}
            value={selected}
            onChange={setPeriod}
            options={[
              { value: "", label: t("lodging.allDates", lang) },
              ...view.periods.map((p) => ({ value: p, label: periodText(p, lang) })),
            ]}
          />
        </div>
      )}
      {actions.error && <ErrorText>{actions.error}</ErrorText>}
      {myStays.length > 0 && (
        <p className="text-[13px] text-text-secondary">
          {t("lodging.staying", lang).replace("{name}", myStays.map((x) => `«${x.name}»`).join(", "))}
        </p>
      )}
      {view.nights.length > 0 && view.tents.length > 0 && (
        <>
          <GroupLabel>{t("lodging.nights", lang)}</GroupLabel>
          <NightsChart nights={view.nights} lang={lang} />
        </>
      )}

      {view.withoutSpot.length > 0 && (
        <NoticeBar title={`${t("lodging.noSpot", lang)} · ${view.withoutSpot.length}`}>
          {worst &&
            `${t("lodging.shortNights", lang)} ${view.short.map((n) => nightText(n.date, lang)).join(", ")}, ${people(
              worst.people
            )} ${t("lodging.for", lang)} ${spotsText(worst.spots, lang)}: `}
          {view.withoutSpot.join(", ")}
        </NoticeBar>
      )}

      {byPeriod(shown).map(({ period: stay, items: inPeriod }) => (
        <Fragment key={stay || "none"}>
          {(stay || view.periods.length > 0) && (
            <h3 className="mt-5 mx-5 text-[17px] font-semibold text-text-primary">
              {stay ? periodText(stay, lang) : t("lodging.noDates", lang)}
            </h3>
          )}
          {byKind(inPeriod).map(({ kind, items }) => (
            <Fragment key={kind}>
              <GroupLabel>{`${t(GROUP_KEYS[kind], lang)} · ${items.length}`}</GroupLabel>
              {items.map((tent) => {
                const full = tent.people.length >= tent.spots;
                const payer = payerName(event.participants, tent.data.buyerUserId, tent.data.buyerName);
                const price = tent.cost
                  ? [
                      payer ? `${fmt(tent.cost)}, ${t("lodging.paidBy", lang)} ${payer}` : fmt(tent.cost),
                      tent.people.length ? `${fmt(tent.cost / tent.people.length)} ${t("lodging.perPerson", lang)}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "";
                const checkIn = whenText(tent.checkInDate, tent.checkInTime, lang);
                const checkOut = whenText(tent.checkOutDate, tent.checkOutTime, lang);
                return (
                  <ItemCard
                    key={tent.id}
                    title={tent.name}
                    badge={
                      <Pill tone={full ? "positive" : "neutral"}>
                        {`${tent.people.length}/${tent.spots}`}
                        {full && ` · ${t("transport.full", lang)}`}
                      </Pill>
                    }
                  >
                    {checkIn && <Row label={t("lodging.checkIn", lang)}>{checkIn}</Row>}
                    {checkOut && <Row label={t("lodging.checkOut", lang)}>{checkOut}</Row>}
                    <ActionRow
                      label={t("lodging.living", lang)}
                      sub={tent.people.map((p) => p.nickname).join(", ") || t("transport.nobodyYet", lang)}
                    >
                      {stayButton(tent)}
                    </ActionRow>
                    {price && <Row label={t("lodging.price", lang)}>{price}</Row>}
                    {tent.notes && <Row label={t("lodging.note", lang)}>{tent.notes}</Row>}
                  </ItemCard>
                );
              })}
            </Fragment>
          ))}
        </Fragment>
      ))}
      {view.tents.length === 0 && <EmptyCard>{t("lodging.empty", lang)}</EmptyCard>}
    </>
  );
}

function NightsChart({ nights, lang }: { nights: Night[]; lang: Lang }) {
  const max = Math.max(...nights.map((n) => Math.max(n.spots, n.people)), 1);
  // Подписи: первая, последняя и пара между ними.
  const step = Math.max(1, Math.ceil((nights.length - 1) / 3));
  const labels = new Set(nights.map((_, i) => i).filter((i) => i % step === 0 || i === nights.length - 1));
  const short = (date: string) =>
    new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`)
    );

  return (
    <Card className="px-5 pt-3 pb-3">
      <div className="flex justify-end gap-4 text-[12px] text-text-secondary">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm bg-accent/40" />
          {t("lodging.enough", lang)}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm bg-[#FF9F0A]" />
          {t("lodging.notEnough", lang)}
        </span>
      </div>
      <div className="mt-3 flex items-end gap-1 h-12">
        {nights.map((n) => (
          <div
            key={n.date}
            title={`${nightText(n.date, lang)}: ${n.people} / ${n.spots}`}
            className={`flex-1 min-w-[3px] rounded-[3px] ${n.people > n.spots ? "bg-[#FF9F0A]" : "bg-accent/40"}`}
            style={{ height: `${Math.max(8, (n.people / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-2 flex gap-1 text-[11px] text-text-secondary">
        {nights.map((n, i) => (
          <span key={n.date} className="flex-1 min-w-[3px] whitespace-nowrap overflow-visible">
            {labels.has(i) ? (
              <span className={i === nights.length - 1 && nights.length > 1 ? "block text-right" : ""}>
                {short(n.date)}
              </span>
            ) : null}
          </span>
        ))}
      </div>
    </Card>
  );
}

function TentSheet({
  tent,
  preset,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  tent?: Tent;
  preset?: Preset;
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const currency = useCurrency();
  const initial = tent?.data ?? preset?.data ?? {};
  const [name, setName] = useState(tent?.name ?? preset?.name ?? "");
  const [kind, setKind] = useState<LodgingKind>(lodgingKind(initial));
  const [spots, setSpots] = useState(numText(initial.totalSeats));
  const [cost, setCost] = useState(numText(initial.cost));
  const [payer, setPayer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [inDate, setInDate] = useState(str(initial.checkInDate));
  const [inTime, setInTime] = useState(str(initial.checkInTime));
  const [outDate, setOutDate] = useState(str(initial.checkOutDate));
  const [outTime, setOutTime] = useState(str(initial.checkOutTime));
  const [notes, setNotes] = useState(str(initial.notes));
  const [localError, setLocalError] = useState("");

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    if (inDate && outDate && `${outDate}T${outTime || "23:59"}` < `${inDate}T${inTime || "00:00"}`) {
      setLocalError(t("lodging.checkOutBeforeIn", lang));
      return;
    }
    const count = toNumber(spots);
    const data: Record<string, unknown> = {
      ...initial,
      kind,
      totalSeats: count ? Math.round(count) : undefined,
      cost: toNumber(cost) || undefined,
      checkInDate: inDate,
      checkInTime: inTime,
      checkOutDate: outDate,
      checkOutTime: outTime,
      notes: notes.trim(),
    };
    onSave(name.trim(), compact(withPayer(data, participants, payer, "buyerUserId", "buyerName", initial)));
  }

  return (
    <Sheet
      title={tent ? name || tent.name : t("lodging.new", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={tent ? t("section.save", lang) : t("section.add", lang)}
      onClose={onClose}
      onSave={save}
      saving={saving}
      error={localError || error}
    >
      <SheetGroup>
        <TextField
          label={t("transport.name", lang)}
          value={name}
          onChange={setName}
          placeholder={t("lodging.namePlaceholder", lang)}
          autoFocus={!tent}
        />
        <FieldRow label={t("lodging.kind", lang)}>
          <Segmented
            size="sm"
            label={t("lodging.kind", lang)}
            value={kind}
            onChange={setKind}
            options={LODGING_KINDS.map((k) => ({ value: k, label: t(`lodging.kind.${k}` as TranslationKey, lang) }))}
          />
        </FieldRow>
        <TextField label={t("lodging.spots", lang)} type="number" value={spots} onChange={setSpots} placeholder="2" />
      </SheetGroup>
      <SheetGroup label={t("lodging.priceHint", lang)}>
        <TextField label={t("lodging.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} />
        <PersonField
          label={t("lodging.whoPaid", lang)}
          value={payer}
          onChange={setPayer}
          participants={participants}
          emptyLabel={t("section.nobody", lang).toLowerCase()}
        />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("lodging.checkIn", lang)} type="date" value={inDate} onChange={setInDate} />
        <TextField label={t("lodging.checkInTime", lang)} type="time" value={inTime} onChange={setInTime} />
        <TextField label={t("lodging.checkOut", lang)} type="date" value={outDate} onChange={setOutDate} />
        <TextField label={t("lodging.checkOutTime", lang)} type="time" value={outTime} onChange={setOutTime} />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("transport.notes", lang)} value={notes} onChange={setNotes} placeholder={t("lodging.notesHint", lang)} />
      </SheetGroup>
    </Sheet>
  );
}
