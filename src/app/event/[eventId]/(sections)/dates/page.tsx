"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useEventDetails } from "@/components/event/EventContext";
import { Card, EmptyCard, ErrorText, Group, GroupLabel, Row, SectionHeader } from "@/components/event/Section";
import { plural, t, useLang, serverError, type TranslationKey } from "@/lib/i18n";
import { formatDateRange } from "@/lib/overview";
import { addDays, buildPresence, Presence, PresenceDay } from "@/lib/presence";
import { eventApi, parseJson, saveMyResponse } from "@/lib/event-api";
import { formatTemp, weatherKind, type Weather } from "@/lib/weather";
import { dateRuns, emptyPlace, hasDates, placesConfig, placesOn, tripPlaces, type TripPlace } from "@/lib/places";

type Lang = "ru" | "en";

const locale = (lang: Lang) => (lang === "ru" ? "ru-RU" : "en-GB");
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

function weekdayDate(date: string, lang: Lang) {
  const text = new Intl.DateTimeFormat(locale(lang), {
    weekday: "short",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utc(date));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export default function DatesPage() {
  const { lang } = useLang();
  const { event, refresh } = useEventDetails();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const presence = useMemo(() => (event ? buildPresence(event) : null), [event]);
  const title = t("section.dates", lang);
  if (!event) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "date_place");

  if (editing && block) {
    const me = event.participants.find((p) => p.userId === user?.userId);
    const answer = me?.surveyResponses.find((r) => r.blockId === block.id);
    const mine = { response: parseJson(answer?.response), version: answer?.version ?? 0 };
    return (
      <DatesEditor
        key={`${block.config}|${mine.version}`}
        eventId={event.id}
        blockId={block.id}
        config={parseJson(block.config)}
        mine={me ? mine : null}
        title={title}
        onDone={async () => {
          await refresh();
          setEditing(false);
        }}
      />
    );
  }

  const note = presence ? (
    <span className="text-[13px] text-text-secondary">
      {formatDateRange(presence.start, presence.end, lang)} ·{" "}
      {plural(presence.days.length, lang, ["день", "дня", "дней"], ["day", "days"])}
    </span>
  ) : null;

  return (
    <>
      <SectionHeader title={title} note={note} onEdit={block ? () => setEditing(true) : undefined} />
      {presence ? <DatesView eventId={event.id} presence={presence} lang={lang} places={tripPlaces(parseJson(block?.config))} /> : (
        <EmptyCard>{t("dates.empty", lang)}</EmptyCard>
      )}
    </>
  );
}

function DatesView({
  eventId,
  presence,
  lang,
  places,
}: {
  eventId: string;
  presence: Presence;
  lang: Lang;
  places: TripPlace[];
}) {
  const today = new Date().toISOString().slice(0, 10);
  const initial = today >= presence.start && today <= presence.end ? today : presence.start;
  const [selected, setSelected] = useState(initial);
  const byDate = new Map(presence.days.map((d) => [d.date, d]));
  const day = byDate.get(selected) ?? presence.days[0];

  const short = (date: string) =>
    new Intl.DateTimeFormat(locale(lang), { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }).format(
      utc(date)
    );
  // «Больше всего» / «Меньше всего»: все дни с таким числом людей, подряд идущие — отрезком.
  const counts = presence.days.map((d) => d.present.length);
  const extreme = (n: number) => {
    const dates = presence.days.filter((d) => d.present.length === n).map((d) => d.date);
    const runs = dateRuns(dates, (d) => addDays(d, 1));
    const people = plural(n, lang, ["человек", "человека", "человек"], ["person", "people"]);
    return `${people} · ${runs.map(([a, b]) => (a === b ? short(a) : formatDateRange(a, b, lang))).join(", ")}`;
  };
  const here = placesOn(places, day.date, presence)
    .map((p) =>
      [
        p.place,
        p.from && `${t("dates.placeFrom", lang)} ${p.from}`,
        p.until && `${t("dates.placeUntil", lang)} ${p.until}`,
      ]
        .filter(Boolean)
        .join(" ")
    )
    .join(" → ");

  return (
    <>
      <Card className="px-5 py-5">
        <div className="flex flex-wrap justify-center gap-x-10 gap-y-6">
          {months(presence.start, presence.end).map((m) => (
            <Month
              key={m}
              month={m}
              lang={lang}
              presence={presence}
              byDate={byDate}
              selected={day.date}
              onSelect={setSelected}
            />
          ))}
        </div>
      </Card>

      <GroupLabel>{t("dates.selected", lang)}</GroupLabel>
      <Card>
        <div className="px-5 pt-4 pb-3">
          <div className="text-xl font-bold tracking-[-0.01em] text-text-primary">{weekdayDate(day.date, lang)}</div>
          <div className="text-[15px] text-text-secondary">
            <span className="font-semibold text-text-primary">{day.present.length}</span>{" "}
            {t("dates.presentOf", lang).replace("{n}", String(presence.going))}
            {presence.going > 0 && ` · ${Math.round((day.present.length / presence.going) * 100)}%`}
          </div>
        </div>
        <div className="border-t border-border-light" />
        <Row label={t("dates.place", lang)}>{here || t("dates.noPlace", lang)}</Row>
        <Row
          label={
            <>
              {t("dates.arriving", lang)} <span className="font-semibold text-positive">+{day.arriving.length}</span>
            </>
          }
        >
          {day.arriving.join(", ") || t("dates.nobody", lang)}
        </Row>
        <Row
          label={
            <>
              {t("dates.leaving", lang)} <span className="font-semibold text-negative">−{day.leaving.length}</span>
            </>
          }
        >
          {day.leaving.join(", ") || t("dates.nobody", lang)}
        </Row>
      </Card>

      <WeatherGroup eventId={eventId} lang={lang} watch={`${places[0]?.place ?? ""}|${presence.start}|${presence.end}`} />

      <Group label={t("dates.whole", lang)}>
        <Row label={t("dates.most", lang)}>{extreme(Math.max(...counts))}</Row>
        <Row label={t("dates.least", lang)}>{extreme(Math.min(...counts))}</Row>
      </Group>
    </>
  );
}

// Прогноз погоды на дни тусовки (Open-Meteo через наш сервер, /api/events/[id]/weather).
function WeatherGroup({ eventId, lang, watch }: { eventId: string; lang: Lang; watch: string }) {
  const [weather, setWeather] = useState<Weather | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch(`/api/events/${eventId}/weather?lang=${lang}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!alive) return;
        setWeather(res.ok ? data : null);
        setError(res.ok ? "" : data.error || t("weather.unknown", lang));
      })
      .catch(() => alive && setError(t("weather.unknown", lang)));
    return () => {
      alive = false;
    };
  }, [eventId, lang, watch]);

  if (error) {
    return (
      <>
        <GroupLabel>{t("weather.title", lang)}</GroupLabel>
        <ErrorText>{serverError(error, lang)}</ErrorText>
      </>
    );
  }
  if (!weather || weather.status === "past" || weather.status === "no_dates") return null;
  if (weather.status !== "ok") {
    const text =
      weather.status === "too_far"
        ? t("weather.tooFar", lang)
        : weather.status === "not_found"
          ? t("weather.notFound", lang).replace("{place}", weather.query)
          : t("weather.noPlace", lang);
    return (
      <>
        <GroupLabel>{t("weather.title", lang)}</GroupLabel>
        <EmptyCard>{text}</EmptyCard>
      </>
    );
  }
  return (
    <>
      <GroupLabel>
        {t("weather.title", lang)} · {weather.place}
      </GroupLabel>
      <Card>
        {weather.days.map((d) => {
          const kind = weatherKind(d.code);
          return (
            <Row key={d.date} label={`${kind.icon} ${weekdayDate(d.date, lang)}`} sub={t(kind.key as TranslationKey, lang)}>
              <span className="tabular-nums">
                <span className="text-text-primary">{formatTemp(d.max)}</span> / {formatTemp(d.min)}
                {d.precipitation !== null && (
                  <span className="block text-[13px]">
                    {t("weather.rainChance", lang)} {Math.round(d.precipitation)}%
                  </span>
                )}
              </span>
            </Row>
          );
        })}
      </Card>
      {weather.partial && <p className="mt-2 mx-5 text-[13px] text-text-secondary">{t("weather.partial", lang)}</p>}
    </>
  );
}

// Месяцы (YYYY-MM), которые задевает поездка.
function months(start: string, end: string): string[] {
  const list: string[] = [];
  for (let m = start.slice(0, 7); m <= end.slice(0, 7) && list.length < 13; ) {
    list.push(m);
    const d = utc(`${m}-01`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    m = d.toISOString().slice(0, 7);
  }
  return list;
}

// Шесть оттенков синего по доле людей на месте.
const SHADES = [
  "bg-accent/15 text-text-primary",
  "bg-accent/30 text-text-primary",
  "bg-accent/45 text-text-primary",
  "bg-accent/65 text-white",
  "bg-accent/80 text-white",
  "bg-accent text-white",
];

function Month({
  month,
  lang,
  presence,
  byDate,
  selected,
  onSelect,
}: {
  month: string;
  lang: Lang;
  presence: Presence;
  byDate: Map<string, PresenceDay>;
  selected: string;
  onSelect: (date: string) => void;
}) {
  const first = `${month}-01`;
  const title = new Intl.DateTimeFormat(locale(lang), { month: "long", year: "numeric", timeZone: "UTC" })
    .format(utc(first))
    .replace(" г.", "");
  const offset = (utc(first).getUTCDay() + 6) % 7; // понедельник — первый
  const dates: string[] = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) dates.push(d);
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale(lang), { weekday: "short", timeZone: "UTC" }).format(utc(addDays("2024-01-01", i)))
  );

  return (
    <div>
      <div className="mb-2 text-[17px] font-semibold text-text-primary">
        {title.charAt(0).toUpperCase() + title.slice(1)}
      </div>
      <div className="grid grid-cols-[repeat(7,40px)] gap-1.5">
        {weekdays.map((w) => (
          <span key={w} className="text-center text-[11px] uppercase text-text-secondary">
            {w}
          </span>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <span key={`e${i}`} />
        ))}
        {dates.map((date) => {
          const info = byDate.get(date);
          const n = Number(date.slice(8));
          if (!info) {
            return (
              <span
                key={date}
                className="h-10 flex items-center justify-center rounded-lg bg-surface text-[13px] text-text-tertiary/60"
              >
                {n}
              </span>
            );
          }
          const share = presence.going ? info.present.length / presence.going : 0;
          const shade = SHADES[Math.min(5, Math.floor(share * 6))];
          return (
            <button
              key={date}
              type="button"
              aria-pressed={date === selected}
              aria-label={`${n}: ${info.present.length}`}
              onClick={() => onSelect(date)}
              className={`h-10 rounded-lg text-[13px] font-semibold tabular-nums ${shade} ${
                date === selected ? "ring-2 ring-accent ring-offset-2 ring-offset-surface-card" : ""
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const field =
  "h-8 px-2.5 rounded-lg bg-surface text-[15px] text-text-primary outline-none focus:ring-2 focus:ring-accent/50";

function DatesEditor({
  eventId,
  blockId,
  config,
  mine,
  title,
  onDone,
}: {
  eventId: string;
  blockId: string;
  config: Record<string, unknown>;
  // Свой ответ на «Даты» (когда приезжаю и уезжаю), как в опроснике; null — не участник.
  mine: { response: Record<string, unknown>; version: number } | null;
  title: string;
  onDone: () => Promise<void>;
}) {
  const { lang } = useLang();
  const s = (k: string) => (typeof config[k] === "string" ? (config[k] as string) : "");
  const own = (r: Record<string, unknown>) => ({
    startDate: typeof r.startDate === "string" ? r.startDate : "",
    endDate: typeof r.endDate === "string" ? r.endDate : "",
  });
  const [myBase, setMyBase] = useState(mine);
  const [my, setMy] = useState(own(mine?.response ?? {}));
  const [form, setForm] = useState({
    startDate: s("startDate"),
    startTime: s("startTime"),
    endDate: s("endDate"),
    endTime: s("endTime"),
  });
  // Места по порядку; у каждого по кнопке «Даты» — свои даты и время.
  const [places, setPlaces] = useState<TripPlace[]>(() => {
    const list = tripPlaces(config);
    return list.length ? list : [emptyPlace()];
  });
  const [open, setOpen] = useState<boolean[]>(() => places.map(hasDates));
  const [added, setAdded] = useState(-1);
  const setPlace = (i: number, changes: Partial<TripPlace>) =>
    setPlaces(places.map((p, j) => (j === i ? { ...p, ...changes } : p)));
  // Закрыть «Даты» — значит, у места своих дат нет.
  const toggleDates = (i: number) => {
    if (open[i]) setPlace(i, { startDate: "", startTime: "", endDate: "", endTime: "" });
    setOpen(open.map((o, j) => (j === i ? !o : o)));
  };
  const addPlace = () => {
    setPlaces([...places, emptyPlace()]);
    setOpen([...open, false]);
    setAdded(places.length);
  };
  const removePlace = (i: number) => {
    setPlaces(places.filter((_, j) => j !== i));
    setOpen(open.filter((_, j) => j !== i));
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function done() {
    if (saving) return;
    if (
      (form.startDate && form.endDate && form.endDate < form.startDate) ||
      (my.startDate && my.endDate && my.endDate < my.startDate) ||
      places.some((p) => p.startDate && p.endDate && p.endDate < p.startDate)
    ) {
      setError(t("dates.endBeforeStart", lang));
      return;
    }
    const nextPlaces = placesConfig(places);
    const changed =
      (Object.keys(form) as (keyof typeof form)[]).some((k) => form[k] !== s(k)) ||
      JSON.stringify(nextPlaces) !== JSON.stringify(placesConfig(tripPlaces(config)));
    setSaving(true);
    const before = own(myBase?.response ?? {});
    if (myBase && (my.startDate !== before.startDate || my.endDate !== before.endDate)) {
      const res = await saveMyResponse(eventId, blockId, { ...myBase.response, ...my }, myBase.version);
      if (!res.ok) {
        setSaving(false);
        if (res.current) {
          // Ответ изменили в другом окне — показываем, что сейчас сохранено.
          setMyBase(res.current);
          setMy(own(res.current.response));
          setError(t("section.conflict", lang));
        } else {
          setError(serverError(res.error, lang) || t("section.error", lang));
        }
        return;
      }
      setMyBase({ response: { ...myBase.response, ...my }, version: res.version });
    }
    if (changed) {
      const next: Record<string, unknown> = { ...config, ...form };
      delete next.places;
      const res = await eventApi.updateConfig(eventId, blockId, { ...next, ...nextPlaces });
      if (!res.ok) {
        setSaving(false);
        setError(serverError(res.error, lang) || t("section.error", lang));
        return;
      }
    }
    await onDone();
  }

  return (
    <>
      <SectionHeader title={title} editing onDone={done} />
      {error && <ErrorText>{error}</ErrorText>}
      {myBase && (
        <>
          <Group label={t("dates.mine", lang)}>
            <Row label={t("dates.myArrival", lang)}>
              <input
                type="date"
                aria-label={t("dates.myArrival", lang)}
                value={my.startDate}
                onChange={(e) => setMy({ ...my, startDate: e.target.value })}
                className={field}
              />
            </Row>
            <Row label={t("dates.myLeaving", lang)}>
              <input
                type="date"
                aria-label={t("dates.myLeaving", lang)}
                value={my.endDate}
                onChange={(e) => setMy({ ...my, endDate: e.target.value })}
                className={field}
              />
            </Row>
          </Group>
          <p className="mx-5 -mt-1 text-[13px] text-text-secondary">{t("dates.mineHint", lang)}</p>
        </>
      )}
      <Group label={t("blockTitle.date_place", lang)}>
        <Row label={t("dates.start", lang)}>
          <span className="flex justify-end gap-2">
            <input type="date" aria-label={t("dates.start", lang)} value={form.startDate} onChange={set("startDate")} className={field} />
            <input type="time" aria-label={t("datePlace.startTime", lang)} value={form.startTime} onChange={set("startTime")} className={field} />
          </span>
        </Row>
        <Row label={t("dates.end", lang)}>
          <span className="flex justify-end gap-2">
            <input type="date" aria-label={t("dates.end", lang)} value={form.endDate} onChange={set("endDate")} className={field} />
            <input type="time" aria-label={t("datePlace.endTime", lang)} value={form.endTime} onChange={set("endTime")} className={field} />
          </span>
        </Row>
        {places.map((p, i) => {
          const label = i === 0 ? t("dates.place", lang) : `${t("dates.place", lang)} ${i + 1}`;
          return (
            <PlaceRows
              key={i}
              label={label}
              value={p}
              open={open[i]}
              autoFocus={i === added}
              lang={lang}
              onChange={(changes) => setPlace(i, changes)}
              onToggleDates={() => toggleDates(i)}
              onRemove={i > 0 ? () => removePlace(i) : undefined}
            />
          );
        })}
        <button
          type="button"
          onClick={addPlace}
          className="block w-full ml-5 pr-5 py-[11px] text-left text-[15px] text-accent border-t border-border-light hover:opacity-70"
        >
          {t("dates.addPlace", lang)}
        </button>
      </Group>
      <p className="mx-5 -mt-1 text-[13px] text-text-secondary">{t("dates.timeHint", lang)}</p>
    </>
  );
}

// Место в режиме изменения: название, справа «Даты»; открытые «Даты» — строки «С» и «По».
function PlaceRows({
  label,
  value,
  open,
  autoFocus,
  lang,
  onChange,
  onToggleDates,
  onRemove,
}: {
  label: string;
  value: TripPlace;
  open: boolean;
  autoFocus: boolean;
  lang: Lang;
  onChange: (changes: Partial<TripPlace>) => void;
  onToggleDates: () => void;
  onRemove?: () => void;
}) {
  const edge = (side: "start" | "end") => {
    const dateKey = side === "start" ? "startDate" : "endDate";
    const timeKey = side === "start" ? "startTime" : "endTime";
    const name = `${label}, ${t(side === "start" ? "dates.placeFromLabel" : "dates.placeToLabel", lang)}`;
    return (
      <Row label={t(side === "start" ? "dates.placeFromLabel" : "dates.placeToLabel", lang)}>
        <span className="flex justify-end gap-2">
          <input
            type="date"
            aria-label={name}
            value={value[dateKey]}
            onChange={(e) => onChange({ [dateKey]: e.target.value })}
            className={field}
          />
          <input
            type="time"
            aria-label={`${name}, ${t("dates.time", lang)}`}
            value={value[timeKey]}
            onChange={(e) => onChange({ [timeKey]: e.target.value })}
            className={field}
          />
        </span>
      </Row>
    );
  };
  return (
    <>
      <Row label={label}>
        <span className="flex items-center justify-end gap-3">
          <input
            aria-label={label}
            value={value.place}
            onChange={(e) => onChange({ place: e.target.value })}
            placeholder={t("dates.placeHint", lang)}
            autoFocus={autoFocus}
            className="w-full min-w-[7rem] sm:min-w-[12rem] bg-transparent text-right text-[15px] text-text-primary placeholder:text-text-tertiary outline-none"
          />
          <button
            type="button"
            aria-pressed={open}
            onClick={onToggleDates}
            className={`flex-none h-[26px] px-2.5 rounded-full text-[13px] font-semibold ${
              open ? "bg-accent text-white" : "bg-accent-soft text-accent"
            }`}
          >
            {t("dates.placeDates", lang)}
          </button>
          {onRemove && (
            <button
              type="button"
              aria-label={`${t("dates.removePlace", lang)}: ${label}`}
              onClick={onRemove}
              className="flex-none text-[17px] leading-none text-text-tertiary hover:text-negative"
            >
              ×
            </button>
          )}
        </span>
      </Row>
      {open && edge("start")}
      {open && edge("end")}
    </>
  );
}
