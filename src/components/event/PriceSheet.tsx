"use client";

import { useState } from "react";
import { useCurrency } from "./EventContext";
import { TextField } from "./Fields";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { t } from "@/lib/i18n";
import { toNumber } from "@/lib/items";

// Окно при отметке «куплено» у позиции без цены: название и цена. Пустая цена — просто «куплено».
// Поменять цену потом — в разделе позиции, в режиме изменения. «Мои вещи» и «Купил» в «Вещах».
export function PriceSheet({
  name,
  lang,
  saving,
  error,
  onClose,
  onSave,
}: {
  name: string;
  lang: "ru" | "en";
  saving: boolean;
  error: string;
  onClose: () => void;
  onSave: (cost: number | undefined) => void;
}) {
  const currency = useCurrency();
  const [cost, setCost] = useState("");
  return (
    <Sheet
      title={name}
      cancelLabel={t("section.cancel", lang)}
      saveLabel={t("section.done", lang)}
      onClose={onClose}
      onSave={() => onSave(toNumber(cost))}
      saving={saving}
      error={error}
    >
      <SheetGroup label={t("packing.priceHint", lang)}>
        <TextField label={t("items.price", lang)} type="number" value={cost} onChange={setCost} placeholder="0" suffix={currency} autoFocus />
      </SheetGroup>
    </Sheet>
  );
}
