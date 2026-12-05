"use client";

import { ReactNode, useState } from "react";
import { t, useLang, type Lang } from "@/lib/i18n";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { LabeledRow, NameField, SeatsRow, TextInputRow } from "./fields";
import {
  numberOrNull,
  saveTo,
  type ActivityTemplateData,
  type LodgingTemplateData,
  type TransportTemplateData,
} from "./data";

// Окна справочников транспорта, ночлега и активностей. Монтируются при открытии,
// поэтому поля берутся из шаблона один раз.

const text = (v: string | null | undefined) => v ?? "";
const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

// Общая обвязка: заголовок, сохранение, ошибки. build возвращает данные или текст ошибки.
function DirectorySheet({
  url,
  id,
  newTitle,
  editTitle,
  build,
  onClose,
  onSaved,
  children,
}: {
  url: string;
  id: string | null;
  newTitle: string;
  editTitle: string;
  build: (lang: Lang) => Record<string, unknown> | string;
  onClose: () => void;
  onSaved: () => void;
  children: ReactNode;
}) {
  const { lang } = useLang();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setError("");
    const payload = build(lang);
    if (typeof payload === "string") {
      setError(payload);
      return;
    }
    setSaving(true);
    const failure = await saveTo(id ? `${url}/${id}` : url, id ? "PATCH" : "POST", payload, lang);
    setSaving(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <Sheet
      title={id ? editTitle : newTitle}
      cancelLabel={t("templates.cancel", lang)}
      saveLabel={t("templates.save", lang)}
      onClose={onClose}
      onSave={handleSave}
      saving={saving}
      error={error}
    >
      {children}
    </Sheet>
  );
}

// Проверки в окне — те же, что на сервере, чтобы ошибка была видна сразу.
function checkName(name: string, lang: Lang) {
  return name.trim().length < 2 ? t("auth.min2chars", lang) : null;
}
function seatsValue(value: string, required: boolean, lang: Lang): number | null | string {
  const n = numberOrNull(value);
  if (n === null) return required ? t("templates.seatsRequired", lang) : null;
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : t("templates.seatsInvalid", lang);
}
function priceValue(value: string, lang: Lang): number | null | string {
  const n = numberOrNull(value);
  if (n === null) return null;
  return Number.isFinite(n) && n >= 0 ? n : t("templates.priceInvalid", lang);
}

interface SheetProps<T> {
  template: T | null;
  onClose: () => void;
  onSaved: () => void;
}

export function TransportSheet({ template, onClose, onSaved }: SheetProps<TransportTemplateData>) {
  const { lang } = useLang();
  const [kind, setKind] = useState<"car" | "other">(template?.kind === "other" ? "other" : "car");
  const [name, setName] = useState(text(template?.name));
  const [seats, setSeats] = useState(num(template?.seats));
  const [notes, setNotes] = useState(text(template?.notes));

  function build(lang: Lang) {
    const nameError = checkName(name, lang);
    if (nameError) return nameError;
    if (kind === "other") return { kind, name: name.trim(), seats: null, notes: notes.trim() };
    const s = seatsValue(seats, true, lang);
    if (typeof s === "string") return s;
    return { kind, name: name.trim(), seats: s, notes: notes.trim() };
  }

  return (
    <DirectorySheet
      url="/api/transport-templates"
      id={template?.id ?? null}
      newTitle={t("transportTpl.newTitle", lang)}
      editTitle={t("transportTpl.editTitle", lang)}
      build={build}
      onClose={onClose}
      onSaved={onSaved}
    >
      <SheetGroup>
        <LabeledRow plain label={t("transportTpl.kind", lang)}>
          <Segmented
            size="sm"
            label={t("transportTpl.kind", lang)}
            value={kind}
            onChange={setKind}
            options={[
              { value: "car", label: t("transportTpl.car", lang) },
              { value: "other", label: t("transportTpl.other", lang) },
            ]}
          />
        </LabeledRow>
        <NameField
          bare
          value={name}
          onChange={setName}
          placeholder={t("transportTpl.namePlaceholder", lang)}
          autoFocus={!template}
        />
        {kind === "car" && <SeatsRow value={seats} onChange={setSeats} />}
      </SheetGroup>
      <SheetGroup>
        <TextInputRow
          label={t("templates.notes", lang)}
          value={notes}
          onChange={setNotes}
          placeholder={t("transportTpl.notesPlaceholder", lang)}
        />
      </SheetGroup>
    </DirectorySheet>
  );
}

export function LodgingSheet({ template, onClose, onSaved }: SheetProps<LodgingTemplateData>) {
  const { lang } = useLang();
  const [name, setName] = useState(text(template?.name));
  const [seats, setSeats] = useState(num(template?.seats));
  const [price, setPrice] = useState(num(template?.price));
  const [notes, setNotes] = useState(text(template?.notes));

  function build(lang: Lang) {
    const nameError = checkName(name, lang);
    if (nameError) return nameError;
    const s = seatsValue(seats, true, lang);
    if (typeof s === "string") return s;
    const p = priceValue(price, lang);
    if (typeof p === "string") return p;
    return { name: name.trim(), seats: s, price: p, notes: notes.trim() };
  }

  return (
    <DirectorySheet
      url="/api/lodging-templates"
      id={template?.id ?? null}
      newTitle={t("lodgingTpl.newTitle", lang)}
      editTitle={t("lodgingTpl.editTitle", lang)}
      build={build}
      onClose={onClose}
      onSaved={onSaved}
    >
      <SheetGroup>
        <NameField
          bare
          value={name}
          onChange={setName}
          placeholder={t("lodgingTpl.namePlaceholder", lang)}
          autoFocus={!template}
        />
        <SeatsRow value={seats} onChange={setSeats} />
        <TextInputRow
          numeric
          label={t("lodgingTpl.price", lang)}
          value={price}
          onChange={setPrice}
          placeholder={t("templates.optional", lang)}
        />
      </SheetGroup>
      <SheetGroup>
        <TextInputRow
          label={t("templates.notes", lang)}
          value={notes}
          onChange={setNotes}
          placeholder={t("lodgingTpl.notesPlaceholder", lang)}
        />
      </SheetGroup>
    </DirectorySheet>
  );
}

export function ActivitySheet({ template, onClose, onSaved }: SheetProps<ActivityTemplateData>) {
  const { lang } = useLang();
  const [name, setName] = useState(text(template?.name));
  const [description, setDescription] = useState(text(template?.description));
  const [seats, setSeats] = useState(num(template?.seats));
  const [price, setPrice] = useState(num(template?.price));

  function build(lang: Lang) {
    const nameError = checkName(name, lang);
    if (nameError) return nameError;
    const s = seatsValue(seats, false, lang);
    if (typeof s === "string") return s;
    const p = priceValue(price, lang);
    if (typeof p === "string") return p;
    return { name: name.trim(), description: description.trim(), seats: s, price: p };
  }

  return (
    <DirectorySheet
      url="/api/activity-templates"
      id={template?.id ?? null}
      newTitle={t("activityTpl.newTitle", lang)}
      editTitle={t("activityTpl.editTitle", lang)}
      build={build}
      onClose={onClose}
      onSaved={onSaved}
    >
      <SheetGroup>
        <NameField
          bare
          value={name}
          onChange={setName}
          placeholder={t("activityTpl.namePlaceholder", lang)}
          autoFocus={!template}
        />
        <TextInputRow
          label={t("activityTpl.description", lang)}
          value={description}
          onChange={setDescription}
          placeholder={t("activityTpl.descriptionPlaceholder", lang)}
        />
      </SheetGroup>
      <SheetGroup>
        <SeatsRow value={seats} onChange={setSeats} placeholder="—" />
        <TextInputRow
          numeric
          label={t("activityTpl.price", lang)}
          value={price}
          onChange={setPrice}
          placeholder={t("templates.optional", lang)}
        />
      </SheetGroup>
    </DirectorySheet>
  );
}
