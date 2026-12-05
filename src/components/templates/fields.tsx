"use client";

import { ReactNode } from "react";
import { t, useLang } from "@/lib/i18n";
import { SheetGroup, SheetRow } from "@/components/ui/Sheet";

// Поля окон вкладки «Шаблоны»: подпись слева, значение справа, как в настройках iOS.

export const rowInput =
  "min-w-0 bg-transparent py-2.5 text-[15px] text-text-primary placeholder:text-text-tertiary focus:outline-none";

// Строка «Название». bare — строкой внутри общей карточки, иначе отдельной карточкой.
export function NameField({
  value,
  onChange,
  placeholder,
  autoFocus,
  bare = false,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoFocus: boolean;
  bare?: boolean;
}) {
  const { lang } = useLang();
  const row = (
    <TextInputRow
      label={t("templates.name", lang)}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      autoFocus={autoFocus}
    />
  );
  return bare ? row : <SheetGroup>{row}</SheetGroup>;
}

// Строка окна с подписью слева и полем справа. Подпись — <label>, чтобы нажатие на неё
// ставило курсор в поле; plain — для строк с кнопками (переключатель «Тип»).
export function LabeledRow({
  label,
  plain = false,
  children,
}: {
  label: string;
  plain?: boolean;
  children: ReactNode;
}) {
  const Tag = plain ? "div" : "label";
  return (
    <SheetRow>
      <Tag className="min-h-[44px] py-1.5 flex items-center justify-between gap-4">
        <span className="shrink-0 text-[15px] text-text-primary">{label}</span>
        {children}
      </Tag>
    </SheetRow>
  );
}

// Текст справа во всю оставшуюся ширину («Примечания», «Описание», «Цена»).
export function TextInputRow({
  label,
  value,
  onChange,
  placeholder,
  numeric = false,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  numeric?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <LabeledRow label={label}>
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={numeric ? "decimal" : undefined}
        autoFocus={autoFocus}
        className="min-w-0 flex-1 bg-transparent text-right text-[15px] text-text-primary placeholder:text-text-tertiary outline-none"
      />
    </LabeledRow>
  );
}

// «Мест» — короткое число в серой плашке справа.
export function SeatsRow({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const { lang } = useLang();
  const label = t("templates.seats", lang);
  return (
    <LabeledRow label={label}>
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ""))}
        placeholder={placeholder}
        inputMode="numeric"
        className="w-[76px] h-7 px-2.5 rounded-lg bg-surface text-right text-[15px] text-text-primary placeholder:text-text-tertiary outline-none"
      />
    </LabeledRow>
  );
}
