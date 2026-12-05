"use client";

import { useState } from "react";
import { t, useLang } from "@/lib/i18n";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet, SheetGroup, SheetRow } from "@/components/ui/Sheet";
import { NameField, rowInput } from "./fields";
import {
  parseList,
  saveTo,
  type DishData,
  type EquipmentItemTemplate,
  type FoodNormProduct,
  type TemplateData,
} from "./data";

// Окна шаблона события и блюда — без изменений, только перенесены из page.tsx.

// Монтируется при открытии, поэтому поля берутся из шаблона один раз.
export function TemplateEditorModal({
  template,
  onClose,
  onSaved,
}: {
  template: TemplateData | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { lang } = useLang();
  const [name, setName] = useState(template?.name ?? "");
  const [items, setItems] = useState(() =>
    parseList<EquipmentItemTemplate>(template?.equipmentItems)
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function updateItem(idx: number, patch: Partial<EquipmentItemTemplate>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  async function handleSave() {
    setError("");
    if (name.trim().length < 2) {
      setError(t("auth.min2chars", lang));
      return;
    }
    setSaving(true);
    const failure = await saveTo(
      template ? `/api/event-templates/${template.id}` : "/api/event-templates",
      template ? "PATCH" : "POST",
      {
        name: name.trim(),
        equipmentItems: items
          .filter((it) => it.name.trim() !== "")
          .map((it) => ({ name: it.name.trim(), quantity: it.quantity.trim(), itemMode: it.itemMode })),
      },
      lang
    );
    setSaving(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <Sheet
      title={template ? t("templates.editTitle", lang) : t("templates.newTitle", lang)}
      cancelLabel={t("templates.cancel", lang)}
      saveLabel={t("templates.save", lang)}
      onClose={onClose}
      onSave={handleSave}
      saving={saving}
      error={error}
    >
      <NameField
        value={name}
        onChange={setName}
        placeholder={t("templates.namePlaceholder", lang)}
        autoFocus={!template}
      />

      <SheetGroup label={t("templates.defaultItems", lang)}>
        {items.map((item, idx) => (
          <SheetRow key={idx} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
            <input
              value={item.name}
              onChange={(e) => updateItem(idx, { name: e.target.value })}
              placeholder={t("templates.equipmentNamePlaceholder", lang)}
              className={`${rowInput} flex-1 basis-32`}
            />
            <input
              value={item.quantity}
              onChange={(e) => updateItem(idx, { quantity: e.target.value })}
              placeholder={t("templates.equipmentQtyPlaceholder", lang)}
              className={`${rowInput} w-24 text-text-secondary`}
            />
            <div className="flex flex-1 basis-full sm:basis-auto sm:flex-none items-center justify-between gap-3 pb-1.5 sm:pb-0">
              <Segmented
                size="sm"
                value={item.itemMode === "buy" ? "buy" : "bring"}
                onChange={(itemMode) => updateItem(idx, { itemMode })}
                options={[
                  { value: "bring", label: t("templates.equipmentModeBring", lang) },
                  { value: "buy", label: t("templates.equipmentModeBuy", lang) },
                ]}
              />
              <button
                type="button"
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                className="text-[15px] text-destructive hover:opacity-70"
              >
                {t("templates.removeEquipment", lang)}
              </button>
            </div>
          </SheetRow>
        ))}
        <SheetRow>
          <button
            type="button"
            onClick={() => setItems((prev) => [...prev, { name: "", quantity: "", itemMode: "bring" }])}
            className="py-3 text-[15px] font-semibold text-accent hover:opacity-70"
          >
            {t("templates.addItem", lang)}
          </button>
        </SheetRow>
      </SheetGroup>
    </Sheet>
  );
}

export function DishEditorModal({
  dish,
  onClose,
  onSaved,
}: {
  dish: DishData | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { lang } = useLang();
  const emptyRow = (): FoodNormProduct => ({
    product: "",
    quantity: "",
    unit: t("dishes.unitDefault", lang),
  });
  const [name, setName] = useState(dish?.name ?? "");
  const [rows, setRows] = useState<FoodNormProduct[]>(() =>
    dish ? parseList<FoodNormProduct>(dish.ingredients) : [emptyRow()]
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function updateRow(idx: number, patch: Partial<FoodNormProduct>) {
    setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  async function handleSave() {
    setError("");
    if (name.trim().length < 2) {
      setError(t("auth.min2chars", lang));
      return;
    }
    setSaving(true);
    const failure = await saveTo(
      dish ? `/api/dishes/${dish.id}` : "/api/dishes",
      dish ? "PATCH" : "POST",
      { name: name.trim(), ingredients: rows.filter((row) => row.product.trim() !== "") },
      lang
    );
    setSaving(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <Sheet
      title={dish ? t("dishes.editTitle", lang) : t("dishes.newTitle", lang)}
      cancelLabel={t("templates.cancel", lang)}
      saveLabel={t("templates.save", lang)}
      onClose={onClose}
      onSave={handleSave}
      saving={saving}
      error={error}
    >
      <NameField
        value={name}
        onChange={setName}
        placeholder={t("dishes.namePlaceholder", lang)}
        autoFocus={!dish}
      />

      <SheetGroup label={t("dishes.ingredients", lang)}>
        {rows.map((row, idx) => (
          <SheetRow key={idx} className="flex items-center gap-3">
            <input
              value={row.product}
              onChange={(e) => updateRow(idx, { product: e.target.value })}
              placeholder={t("dishes.productPlaceholder", lang)}
              className={`${rowInput} flex-1`}
            />
            <input
              value={row.quantity}
              onChange={(e) => updateRow(idx, { quantity: e.target.value })}
              placeholder={t("dishes.qtyPlaceholder", lang)}
              inputMode="decimal"
              className={`${rowInput} w-14 text-right`}
            />
            <input
              value={row.unit}
              onChange={(e) => updateRow(idx, { unit: e.target.value })}
              aria-label={t("dishes.unit", lang)}
              className={`${rowInput} w-10 text-text-secondary`}
            />
            <button
              type="button"
              onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
              className="shrink-0 text-[15px] text-destructive hover:opacity-70"
            >
              {t("dishes.remove", lang)}
            </button>
          </SheetRow>
        ))}
        <SheetRow>
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, emptyRow()])}
            className="py-3 text-[15px] font-semibold text-accent hover:opacity-70"
          >
            {t("dishes.addProduct", lang)}
          </button>
        </SheetRow>
      </SheetGroup>
    </Sheet>
  );
}
