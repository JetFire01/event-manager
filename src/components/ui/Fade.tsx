"use client";

import { ReactNode, useLayoutEffect, useRef, useState } from "react";

// Текст в одну строку. Не помещается — конец плавно становится прозрачным (класс fade-end),
// полный текст — во всплывающей подсказке. Короткий текст не меняется.
export function Fade({
  children,
  title,
  className = "",
}: {
  children: ReactNode;
  // Подсказка при обрезке; по умолчанию — сам текст, если он строка.
  title?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setCut(el.scrollWidth > el.clientWidth + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children]);
  const hint = title ?? (typeof children === "string" ? children : undefined);
  return (
    <span
      ref={ref}
      data-fade={cut ? "" : undefined}
      title={cut ? hint : undefined}
      className={`block min-w-0 overflow-hidden whitespace-nowrap ${cut ? "fade-end" : ""} ${className}`}
    >
      {children}
    </span>
  );
}
