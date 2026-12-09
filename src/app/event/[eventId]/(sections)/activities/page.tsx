"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useEventDetails, useMoney, useCurrency } from "@/components/event/EventContext";
import { EditRow, EmptyCard, ErrorText, Group, GroupLabel, ItemCard, Pill, Row, SectionHeader } from "@/components/event/Section";
import { PersonField, TextField } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { TemplatePicker, useDirectory, type TemplatePreset } from "@/components/event/TemplatePicker";
import { activitySummary, type ActivityTemplateData } from "@/lib/template-summary";
import { plural, t, useLang } from "@/lib/i18n";
import { Activity, activities } from "@/lib/activities";
import { eventApi } from "@/lib/event-api";
import { compact, numText, payerId, payerName, str, toNumber, withPayer } from "@/lib/items";

type Lang = "ru" | "en";

const locale = (lang: Lang) => (lang === "ru" ? "ru-RU" : "en-GB");
const formatDay = (date: string, lang: Lang, weekday = true) =>
  new Intl.DateTimeFormat(locale(lang), {
    ...(weekday ? { weekday: "short" as const } : {}),
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

// «сб 11 июля, 10:00», «вт 14 июля, весь день», «10:00» (без даты).
const whenText = (a: Activity, lang: Lang) => [a.date ? formatDay(a.date, lang) : "", a.time].filter(Boolean).join(", ");
const seatsText = (n: number, lang: Lang) => plural(n, lang, ["место", "места", "мест"], ["spot", "spots"]);
// «120, платил Аня» — покупки для активности.
const costText = (a: Activity, people: EventParticipant[], lang: Lang, fmt: (n: number) => string) => {
  if (!a.cost) return "";
  const payer = payerName(people, a.data.buyerUserId, a.data.buyerName);
  return payer ? `${fmt(a.cost)}, ${t("activities.paidBy", lang)} ${payer}` : fmt(a.cost);
};

export default function ActivitiesPage() {
  const fmt = useMoney();
  const { lang } = useLang();
  const { user } = useAuth();
  const { event } = useEventDetails();
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<{ activity?: Activity; preset?: TemplatePreset } | null>(null);
  const [picking, setPicking] = useState(false);
  const directory = useDirectory<ActivityTemplateData>("/api/activity-templates", editing);
  const actions = useItemActions();
  const title = t("section.activities", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "activities");
  const list = activities(event);
  const label = `${t("section.activities", lang)} · ${list.length}`;
  const sheetEl = sheet && block && (
    <ActivitySheet
      key={sheet.activity?.id ?? "new"}
      activity={sheet.activity}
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
        if (await actions.save(sheet.activity?.blockId ?? block.id, sheet.activity?.id, name, data)) setSheet(null);
      }}
    />
  );

  if (editing) {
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
          <Group label={label}>
            {list.map((a) => (
              <EditRow
                key={a.id}
                label={a.name}
                sub={[
                  whenText(a, lang),
                  a.seats ? seatsText(a.seats, lang) : "",
                  costText(a, event.participants, lang, fmt),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onEdit={() => {
                  actions.setError("");
                  setSheet({ activity: a });
                }}
                onDelete={() => actions.remove(a.blockId, a.id, a.name)}
              />
            ))}
          </Group>
        ) : (
          <EmptyCard>{t("activities.empty", lang)}</EmptyCard>
        )}
        {sheetEl}
        {picking && directory && (
          <TemplatePicker
            items={directory}
            subtitle={(x) => activitySummary(x, lang)}
            onClose={() => setPicking(false)}
            onPick={(x) => {
              setPicking(false);
              actions.setError("");
              setSheet({ preset: { name: x.name, data: { notes: x.description ?? "", totalSeats: x.seats } } });
            }}
          />
        )}
      </>
    );
  }

  const me = user.userId;
  return (
    <>
      <SectionHeader title={title} onEdit={() => setEditing(true)} />
      {actions.error && <ErrorText>{actions.error}</ErrorText>}
      {list.length > 0 && <GroupLabel>{label}</GroupLabel>}
      {list.map((a) => {
        const mine = a.going.find((g) => g.userId === me);
        const full = a.seats > 0 && a.going.length >= a.seats;
        const sub = [
          a.notes,
          a.deadline ? `${t("activities.signUpUntil", lang)} ${formatDay(a.deadline, lang, false)}` : "",
          costText(a, event.participants, lang, fmt),
          a.cost && a.going.length ? `${fmt(a.cost / a.going.length)} ${t("activities.perPerson", lang)}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const pill = "px-3.5 py-1 rounded-full text-[13px] font-semibold disabled:opacity-40";
        return (
          <ItemCard
            key={a.id}
            title={a.name}
            sub={sub || undefined}
            badge={mine ? <Pill tone="positive">{t("activities.youGo", lang)}</Pill> : undefined}
          >
            {whenText(a, lang) && <Row label={t("activities.when", lang)}>{whenText(a, lang)}</Row>}
            <div className="ml-5 pr-5 py-2.5 flex items-center justify-between gap-4 border-t border-border-light first:border-t-0">
              <span
                className="min-w-0 text-[15px] text-text-primary"
                title={a.going.map((g) => g.nickname).join(", ") || undefined}
              >
                {t("activities.going", lang)}{" "}
                <span className="text-text-secondary tabular-nums">
                  {a.seats ? `${a.going.length} ${t("items.of", lang)} ${a.seats}` : a.going.length}
                </span>
                {a.going.length > 0 && (
                  <span className="block text-[13px] text-text-secondary break-words">
                    {a.going.map((g) => g.nickname).join(", ")}
                  </span>
                )}
              </span>
              {mine ? (
                <button
                  type="button"
                  onClick={() => actions.run(() => eventApi.unclaim(event.id, mine.claimId))}
                  className={`${pill} bg-border-light text-text-primary`}
                >
                  {t("activities.notGoing", lang)}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={full}
                  onClick={() => actions.run(() => eventApi.claim(event.id, a.id, "opt_in"))}
                  className={`${pill} bg-accent-soft text-accent`}
                >
                  {full ? t("activities.full", lang) : t("activities.join", lang)}
                </button>
              )}
            </div>
          </ItemCard>
        );
      })}
      {list.length === 0 && <EmptyCard>{t("activities.empty", lang)}</EmptyCard>}
    </>
  );
}

function ActivitySheet({
  activity,
  preset,
  participants,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  activity?: Activity;
  preset?: TemplatePreset;
  participants: EventParticipant[];
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const currency = useCurrency();
  const initial = activity?.data ?? preset?.data ?? {};
  const [name, setName] = useState(activity?.name ?? preset?.name ?? "");
  const [notes, setNotes] = useState(str(initial.notes));
  const [date, setDate] = useState(activity?.date ?? "");
  const [time, setTime] = useState(str(initial.time));
  const [seats, setSeats] = useState(numText(initial.totalSeats));
  const [deadline, setDeadline] = useState(activity?.deadline ?? "");
  const [cost, setCost] = useState(numText(initial.cost));
  const [buyer, setBuyer] = useState(payerId(participants, initial.buyerUserId, initial.buyerName));
  const [localError, setLocalError] = useState("");

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    const count = toNumber(seats);
    const data: Record<string, unknown> = {
      ...initial,
      notes: notes.trim(),
      date,
      time: time.trim(),
      totalSeats: count ? Math.round(count) : undefined,
      deadline,
      cost: toNumber(cost) || undefined,
    };
    onSave(name.trim(), compact(withPayer(data, participants, buyer, "buyerUserId", "buyerName", initial)));
  }

  return (
    <Sheet
      title={activity ? name || activity.name : t("activities.new", lang)}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={activity ? t("section.save", lang) : t("section.add", lang)}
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
          placeholder={t("activities.namePlaceholder", lang)}
          autoFocus={!activity}
        />
        <TextField
          label={t("activities.description", lang)}
          value={notes}
          onChange={setNotes}
          placeholder={t("activities.descriptionHint", lang)}
        />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("activities.date", lang)} type="date" value={date} onChange={setDate} />
        <TextField
          label={t("activities.time", lang)}
          value={time}
          onChange={setTime}
          placeholder={t("activities.timeHint", lang)}
        />
        <TextField label={t("lodging.spots", lang)} type="number" value={seats} onChange={setSeats} placeholder="—" />
        <TextField label={t("activities.deadline", lang)} type="date" value={deadline} onChange={setDeadline} />
      </SheetGroup>
      <SheetGroup label={t("activities.priceHint", lang)}>
        <TextField label={t("activities.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} />
        <PersonField
          label={t("activities.whoBought", lang)}
          value={buyer}
          onChange={setBuyer}
          participants={participants}
          emptyLabel={t("section.nobody", lang).toLowerCase()}
        />
      </SheetGroup>
    </Sheet>
  );
}
