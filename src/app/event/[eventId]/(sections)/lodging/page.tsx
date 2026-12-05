"use client";

import { useState } from "react";
import { useEventDetails } from "@/components/event/EventContext";
import {
  Card,
  EditRow,
  EmptyCard,
  ErrorText,
  Group,
  GroupLabel,
  ItemCard,
  NoticeBar,
  Pill,
  Row,
  SectionHeader,
} from "@/components/event/Section";
import { TextField } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { TemplatePicker, useDirectory, type TemplatePreset as Preset } from "@/components/event/TemplatePicker";
import { lodgingSummary, type LodgingTemplateData } from "@/lib/template-summary";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { plural, t, useLang } from "@/lib/i18n";
import { formatDateRange } from "@/lib/overview";
import { addDays } from "@/lib/presence";
import { buildLodging, Night, Tent, tents } from "@/lib/lodging";
import { compact, numText, str, toNumber } from "@/lib/items";

type Lang = "ru" | "en";

const spotsText = (n: number, lang: Lang) => plural(n, lang, ["место", "места", "мест"], ["spot", "spots"]);
const nightText = (date: string, lang: Lang) => formatDateRange(date, addDays(date, 1), lang);

export default function LodgingPage() {
  const { lang } = useLang();
  const { event } = useEventDetails();
  const [editing, setEditing] = useState(false);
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
    const total = list.reduce((s, x) => s + x.spots, 0);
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
          <Group label={`${t("lodging.tents", lang)} · ${list.length} · ${spotsText(total, lang)}`}>
            {list.map((tent) => (
              <EditRow
                key={tent.id}
                label={tent.name}
                sub={[spotsText(tent.spots, lang), tent.notes].filter(Boolean).join(" · ")}
                onEdit={() => {
                  actions.setError("");
                  setSheet({ tent });
                }}
                onDelete={() => block && actions.remove(block.id, tent.id, tent.name)}
              />
            ))}
          </Group>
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
              // Цена из шаблона не переносится: у ночлега в тусовке её нет.
              setSheet({ preset: { name: x.name, data: { totalSeats: x.seats, notes: x.notes ?? "" } } });
            }}
          />
        )}
      </>
    );
  }

  const view = buildLodging(event);
  const people = (n: number) => plural(n, lang, ["человек", "человека", "человек"], ["person", "people"]);

  return (
    <>
      <SectionHeader title={title} onEdit={() => setEditing(true)} />
      {view.nights.length > 0 && view.tents.length > 0 && (
        <>
          <GroupLabel>{t("lodging.nights", lang)}</GroupLabel>
          <NightsChart nights={view.nights} spots={view.spots} lang={lang} />
        </>
      )}

      {view.withoutSpot.length > 0 && (
        <NoticeBar title={`${t("lodging.noSpot", lang)} · ${view.withoutSpot.length}`}>
          {view.short.length > 0 &&
            `${t("lodging.shortNights", lang)} ${view.short.map((n) => nightText(n.date, lang)).join(", ")}, ${people(
              Math.max(...view.short.map((n) => n.people))
            )} ${t("lodging.for", lang)} ${spotsText(view.spots, lang)}: `}
          {view.withoutSpot.join(", ")}
        </NoticeBar>
      )}

      {view.tents.length > 0 && <GroupLabel>{`${t("lodging.tents", lang)} · ${view.tents.length}`}</GroupLabel>}
      {view.tents.map((tent) => {
        const full = tent.people.length >= tent.spots;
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
            <Row label={t("lodging.living", lang)}>
              {tent.people.map((p) => p.nickname).join(", ") || t("transport.nobodyYet", lang)}
            </Row>
            {tent.notes && <Row label={t("lodging.note", lang)}>{tent.notes}</Row>}
          </ItemCard>
        );
      })}
      {view.tents.length === 0 && <EmptyCard>{t("lodging.empty", lang)}</EmptyCard>}
    </>
  );
}

function NightsChart({ nights, spots, lang }: { nights: Night[]; spots: number; lang: Lang }) {
  const max = Math.max(spots, ...nights.map((n) => n.people), 1);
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
            title={`${nightText(n.date, lang)}: ${n.people} / ${spots}`}
            className={`flex-1 min-w-[3px] rounded-[3px] ${n.people > spots ? "bg-[#FF9F0A]" : "bg-accent/40"}`}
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
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  tent?: Tent;
  preset?: Preset;
  lang: Lang;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (name: string, data: Record<string, unknown>) => void;
}) {
  const initial = tent?.data ?? preset?.data ?? {};
  const [name, setName] = useState(tent?.name ?? preset?.name ?? "");
  const [spots, setSpots] = useState(numText(initial.totalSeats));
  const [notes, setNotes] = useState(str(initial.notes));
  const [localError, setLocalError] = useState("");

  function save() {
    if (!name.trim()) {
      setLocalError(t("section.nameRequired", lang));
      return;
    }
    const count = toNumber(spots);
    const data = { ...initial, totalSeats: count ? Math.round(count) : undefined, notes: notes.trim() };
    if (!count) delete data.totalSeats;
    onSave(name.trim(), compact(data));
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
        <TextField label={t("lodging.spots", lang)} type="number" value={spots} onChange={setSpots} placeholder="2" />
      </SheetGroup>
      <SheetGroup>
        <TextField label={t("transport.notes", lang)} value={notes} onChange={setNotes} placeholder={t("lodging.notesHint", lang)} />
      </SheetGroup>
    </Sheet>
  );
}
