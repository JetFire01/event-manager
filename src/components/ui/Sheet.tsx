"use client";

import { ReactNode, useEffect, useRef } from "react";

interface SheetProps {
  title: string;
  cancelLabel: string;
  // Без saveLabel / onSave — окно выбора: только «Отмена».
  saveLabel?: string;
  onClose: () => void;
  onSave?: () => void;
  saving?: boolean;
  error?: string;
  children: ReactNode;
}

// Окно в стиле листа iOS: в шапке «Отмена» / заголовок / «Сохранить», внутри серый
// фон и белые группы полей (SheetGroup). Показывается, пока смонтировано.
export function Sheet({
  title,
  cancelLabel,
  saveLabel,
  onClose,
  onSave,
  saving,
  error,
  children,
}: SheetProps) {
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  useEffect(() => {
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex p-4 bg-black/40 backdrop-blur-sm overflow-y-auto overscroll-contain"
      onClick={(e) => {
        if (e.target === overlayRef.current) onClose();
      }}
    >
      {/* m-auto, а не items-center: иначе у окна выше экрана верх недоступен. */}
      <form
        role="dialog"
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) onSave?.();
        }}
        className="w-full max-w-[560px] m-auto bg-surface rounded-[var(--radius-apple-lg)] shadow-[var(--shadow-apple-lg)]"
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-4 pb-3">
          <button
            type="button"
            onClick={onClose}
            className="justify-self-start text-[15px] text-accent hover:opacity-70 transition-opacity"
          >
            {cancelLabel}
          </button>
          <h2 className="text-[17px] font-semibold text-text-primary text-center">{title}</h2>
          {saveLabel ? (
            <button
              type="submit"
              disabled={saving}
              className="justify-self-end text-[15px] font-semibold text-accent hover:opacity-70 transition-opacity disabled:opacity-40"
            >
              {saveLabel}
            </button>
          ) : (
            <span />
          )}
        </div>
        <div className="flex flex-col gap-5 px-4 pb-4">
          {error && (
            <p role="alert" className="px-4 text-sm text-destructive">
              {error}
            </p>
          )}
          {children}
        </div>
      </form>
    </div>
  );
}

// Белая группа строк; label — серая подпись над ней.
export function SheetGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      {label && <h3 className="px-4 text-[13px] text-text-secondary">{label}</h3>}
      <div className="bg-surface-card rounded-[var(--radius-apple)] overflow-hidden">
        {children}
      </div>
    </section>
  );
}

// Строка группы: разделитель с отступом слева, у первой строки его нет.
export function SheetRow({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`ml-4 pr-4 border-t border-border-light first:border-t-0 ${className}`}>
      {children}
    </div>
  );
}
