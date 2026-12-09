"use client";

import { ReactNode, useId } from "react";
import { SheetRow } from "@/components/ui/Sheet";
import { EventParticipant } from "@/components/event/EventContext";

// Поля окон «Добавить» в разделах: подпись слева, значение справа, как в настройках iOS.

const input =
  "min-w-0 flex-1 bg-transparent text-right text-[15px] text-text-primary placeholder:text-text-tertiary outline-none";

// Если поле не помещается рядом с подписью (узкий экран), оно переносится на строку ниже.
export function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SheetRow className="min-h-[44px] py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
      <span className="flex-none text-[15px] text-text-primary">{label}</span>
      {children}
    </SheetRow>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  autoFocus,
  suggestions,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: "text" | "number" | "date" | "time";
  autoFocus?: boolean;
  suggestions?: string[]; // подсказки при вводе (например, уже заведённые категории)
  suffix?: string; // подпись справа от поля, например код валюты у цены
}) {
  const id = useId();
  const listId = suggestions?.length ? `${id}-list` : undefined;
  return (
    <FieldRow label={label}>
      {listId && (
        <datalist id={listId}>
          {suggestions!.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      <input
        aria-label={label}
        list={listId}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        step={type === "number" ? "any" : undefined}
        min={type === "number" ? 0 : undefined}
        inputMode={type === "number" ? "decimal" : undefined}
        className={input}
      />
      {suffix && <span className="flex-none text-[15px] text-text-secondary">{suffix}</span>}
    </FieldRow>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  placeholder,
  rows = 5,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
}) {
  return (
    <SheetRow className="py-2">
      <textarea
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        autoFocus={autoFocus}
        className="w-full bg-transparent text-[15px] text-text-primary placeholder:text-text-tertiary outline-none resize-y"
      />
    </SheetRow>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <FieldRow label={label}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 max-w-[60%] bg-transparent text-right text-[15px] text-text-secondary outline-none cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldRow>
  );
}

// Выбор участника («Кто заплатил», «Кто купил»). Пустое значение — «никто».
export function PersonField({
  label,
  value,
  onChange,
  participants,
  emptyLabel,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  participants: EventParticipant[];
  emptyLabel: string;
}) {
  return (
    <SelectField
      label={label}
      value={value}
      onChange={onChange}
      options={[
        { value: "", label: emptyLabel },
        ...participants.map((p) => ({ value: p.user.id, label: p.user.nickname })),
      ]}
    />
  );
}

// Переключатель как в iOS.
export function ToggleField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <FieldRow label={label}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative flex-none w-[51px] h-[31px] rounded-full transition-colors ${
          checked ? "bg-[#34C759]" : "bg-border-light"
        }`}
      >
        <span
          className={`absolute top-[2px] left-[2px] w-[27px] h-[27px] rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
    </FieldRow>
  );
}
