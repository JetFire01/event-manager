"use client";

import { ReactNode } from "react";
import { t, useLang } from "@/lib/i18n";
import { useEventDetails } from "./EventContext";
import { Fade } from "@/components/ui/Fade";

// Общие кирпичики страниц вкладки «Событие» — по макету docs/specs/event-page.

// Заголовок раздела. aside — то, что стоит справа в режиме просмотра (переключатель,
// сводка). canEdit — показать «Изменить»; в режиме правки вместо неё «Добавить» и «Готово».
export function SectionHeader({
  title,
  note,
  aside,
  editing = false,
  onEdit,
  onDone,
  onAdd,
  addLabel,
  onFromTemplate,
}: {
  title: string;
  // Подпись слева, рядом с названием (в режиме изменения скрыта).
  note?: ReactNode;
  aside?: ReactNode;
  editing?: boolean;
  onEdit?: () => void;
  onDone?: () => void;
  onAdd?: () => void;
  addLabel?: string;
  // «Из шаблона» — рядом с «Добавить», если в справочнике что-то есть.
  onFromTemplate?: () => void;
}) {
  const { lang } = useLang();
  // Тусовка в архиве — только чтение: кнопки «Изменить» нет.
  const { event } = useEventDetails();
  if (event?.archivedAt) onEdit = undefined;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {note && !editing ? (
          <div className="flex flex-wrap items-baseline gap-x-3 min-w-0">
            <h2 className="text-[22px] font-bold tracking-[-0.01em] text-text-primary">{title}</h2>
            {note}
          </div>
        ) : (
          <h2 className="text-[22px] font-bold tracking-[-0.01em] text-text-primary">{title}</h2>
        )}
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          {!editing && aside}
          {!editing && onEdit && (
            <button type="button" onClick={onEdit} className="text-[15px] text-accent hover:opacity-70">
              {t("section.edit", lang)}
            </button>
          )}
          {editing && onFromTemplate && (
            <button type="button" onClick={onFromTemplate} className="text-[15px] text-accent hover:opacity-70">
              {t("section.fromTemplate", lang)}
            </button>
          )}
          {editing && onAdd && (
            <button type="button" onClick={onAdd} className="text-[15px] text-accent hover:opacity-70">
              {addLabel ?? t("section.add", lang)}
            </button>
          )}
          {editing && onDone && (
            <button
              type="button"
              onClick={onDone}
              className="h-[30px] px-4 rounded-full bg-accent text-white text-[15px] font-semibold"
            >
              {t("section.done", lang)}
            </button>
          )}
        </div>
      </div>
      {editing && (
        <div className="px-4 py-2.5 rounded-xl bg-accent-soft text-[13px] text-accent">
          {t("section.editMode", lang)}
        </div>
      )}
    </>
  );
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <section className={`bg-surface-card rounded-2xl shadow-apple overflow-hidden ${className}`}>
      {children}
    </section>
  );
}

export function GroupLabel({ children }: { children: ReactNode }) {
  return <h3 className="mt-3 mx-5 text-[13px] font-medium text-text-secondary">{children}</h3>;
}

// Серая подпись и белая карточка со строками.
export function Group({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <>
      <GroupLabel>{label}</GroupLabel>
      <Card>{children}</Card>
    </>
  );
}

// Строка как в настройках iOS: разделитель с отступом слева, у первой строки его нет.
export function Row({
  label,
  sub,
  tone = "",
  children,
}: {
  label: ReactNode;
  sub?: ReactNode;
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ml-5 pr-5 py-[11px] flex items-center justify-between gap-4 border-t border-border-light first:border-t-0">
      {/* Подпись переносится только между словами: длинное значение справа не рвёт «Цена» на «Цен / а». */}
      <span className="min-w-min">
        <span className="block text-[15px] text-text-primary break-words">{label}</span>
        {sub && <span className="block text-[13px] text-text-secondary">{sub}</span>}
      </span>
      {children || children === 0 ? (
        <span className={`min-w-0 text-right text-[15px] ${tone || "text-text-secondary"}`}>{children}</span>
      ) : null}
    </div>
  );
}

// Строка с кнопкой справа: название, подпись (кто едет / живёт) и «Поеду / Не поеду», «Живу / Не живу».
export function ActionRow({ label, sub, children }: { label: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="ml-5 pr-5 py-2.5 flex items-center justify-between gap-4 border-t border-border-light first:border-t-0">
      <span className="min-w-0">
        <span className="block text-[15px] text-text-primary break-words">{label}</span>
        {sub && <span className="block text-[13px] text-text-secondary break-words">{sub}</span>}
      </span>
      {children}
    </div>
  );
}

// «Изменить» (синим) и «Удалить» (красным) справа у строки в режиме правки.
export function RowActions({ onEdit, onDelete }: { onEdit?: () => void; onDelete?: () => void }) {
  const { lang } = useLang();
  return (
    <span className="flex-none flex items-center gap-4">
      {onEdit && (
        <button type="button" onClick={onEdit} className="text-[15px] text-accent hover:opacity-70">
          {t("section.edit", lang)}
        </button>
      )}
      {onDelete && (
        <button type="button" onClick={onDelete} className="text-[15px] text-destructive hover:opacity-70">
          {t("section.delete", lang)}
        </button>
      )}
    </span>
  );
}

// Бейдж-пилюля: серый, зелёный (всё готово), оранжевый (не хватает), синий (про тебя).
export function Pill({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "positive" | "notice" | "accent";
  children: ReactNode;
}) {
  const colors = {
    neutral: "bg-border-light text-text-primary",
    positive: "bg-positive-soft text-positive",
    notice: "bg-notice-soft text-notice",
    accent: "bg-accent-soft text-accent",
  }[tone];
  return (
    <span className={`flex-none px-2.5 py-[3px] rounded-full text-[13px] font-semibold tabular-nums ${colors}`}>
      {children}
    </span>
  );
}

// Оранжевая плашка «не хватает»: «Без места · 5  6 июля: Костя, Оля…».
export function NoticeBar({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="px-4 py-3 rounded-xl bg-notice-soft text-[14px]">
      <span className="font-semibold text-notice">{title}</span>
      {children && <span className="ml-2.5 text-text-secondary">{children}</span>}
    </div>
  );
}

export function EmptyCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <p className="px-5 py-4 text-[15px] text-text-secondary">{children}</p>
    </Card>
  );
}

// Сообщение об ошибке сохранения/удаления под заголовком.
export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mx-5 text-[13px] text-destructive">
      {children}
    </p>
  );
}

// Карточка позиции (машина, палатка, активность): жирный заголовок, бейдж справа, строки.
export function ItemCard({
  title,
  sub,
  badge,
  fade = false,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  badge?: ReactNode;
  // Название и подпись — в одну строку, длинные плавно обрезаются (Fade).
  fade?: boolean;
  children?: ReactNode;
}) {
  return (
    <Card>
      <div className="px-5 py-3.5 flex items-start justify-between gap-4">
        <span className="min-w-0 flex-1">
          <h4 className="text-[17px] font-semibold text-text-primary break-words">
            {fade ? <Fade>{title}</Fade> : title}
          </h4>
          {sub &&
            (fade ? (
              <Fade className="text-[13px] text-text-secondary">{sub}</Fade>
            ) : (
              <span className="block text-[13px] text-text-secondary break-words">{sub}</span>
            ))}
        </span>
        {/* Отметка («Ты идёшь») не сжимается и не переносится, сколько бы ни было текста слева. */}
        {badge && <span className="flex-none whitespace-nowrap pt-0.5">{badge}</span>}
      </div>
      {children && <div className="border-t border-border-light">{children}</div>}
    </Card>
  );
}

// Строка списка в режиме правки: название, подпись и «Изменить / Удалить».
export function EditRow({
  label,
  sub,
  onEdit,
  onDelete,
}: {
  label: ReactNode;
  sub?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className="ml-5 pr-5 py-[9px] flex items-center justify-between gap-4 border-t border-border-light first:border-t-0">
      <span className="min-w-0">
        <span className="block text-[15px] text-text-primary break-words">{label}</span>
        {sub && <span className="block text-[13px] text-text-secondary break-words">{sub}</span>}
      </span>
      <RowActions onEdit={onEdit} onDelete={onDelete} />
    </div>
  );
}

// Выпадающий выбор в виде серой пилюли: «Выезд: Все выезды ▲▼». На телефоне — барабан iOS.
export function PillSelect({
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
    <label className="relative inline-flex items-center h-[30px] pl-3.5 pr-8 rounded-full bg-border-light text-[15px]">
      <span className="text-text-secondary">{label}:</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none bg-transparent pl-1.5 font-medium text-text-primary outline-none cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute right-3 text-[10px] leading-[9px] text-text-secondary">
        ▲<br />▼
      </span>
    </label>
  );
}
