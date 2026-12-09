"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLang, t } from "@/lib/i18n";
import { EVENT_SECTIONS, sectionHref } from "@/lib/event-sections";

// Полоса разделов вкладки «Событие». Не помещается — листается вбок; с той стороны,
// где есть ещё разделы, — стрелка (нажатие листает полосу).
export function SectionNav({ eventId }: { eventId: string }) {
  const { lang } = useLang();
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  // Активный раздел должен быть виден и на узком экране.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const update = () => {
      // 1 px — запас на дробные размеры при масштабе.
      const left = nav.scrollLeft > 1;
      const right = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    update();
    nav.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => {
      nav.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);

  const scroll = (dir: -1 | 1) => {
    const nav = navRef.current;
    if (nav) nav.scrollBy({ left: dir * nav.clientWidth * 0.7, behavior: "smooth" });
  };

  return (
    <div className="relative">
      <nav
        ref={navRef}
        aria-label={t("section.nav", lang)}
        className="flex gap-1 p-1 bg-surface rounded-[var(--radius-apple)] overflow-x-auto [scrollbar-width:none]"
      >
        {EVENT_SECTIONS.map((section) => {
          const href = sectionHref(eventId, section.slug);
          const active = pathname === href;
          return (
            <Link
              key={section.slug}
              ref={active ? activeRef : undefined}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex-none px-3.5 py-2 rounded-[10px] text-sm font-medium whitespace-nowrap transition-all duration-200 ${
                active
                  ? "bg-surface-card text-text-primary shadow-sm"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {t(section.labelKey, lang)}
            </Link>
          );
        })}
      </nav>
      {more.left && <MoreArrow side="left" label={t("section.navBack", lang)} onClick={() => scroll(-1)} />}
      {more.right && <MoreArrow side="right" label={t("section.navMore", lang)} onClick={() => scroll(1)} />}
    </div>
  );
}

function MoreArrow({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  const left = side === "left";
  return (
    <button
      type="button"
      data-nav-more={side}
      aria-label={label}
      // Не в порядке Tab: с клавиатуры полоса и так листается к выбранному разделу.
      tabIndex={-1}
      onClick={onClick}
      className={`absolute inset-y-0 ${left ? "left-0 pl-1.5 pr-4 rounded-l-[var(--radius-apple)]" : "right-0 pr-1.5 pl-4 rounded-r-[var(--radius-apple)]"} flex items-center text-text-secondary hover:text-text-primary ${
        left ? "bg-linear-to-r" : "bg-linear-to-l"
      } from-surface from-55% to-transparent`}
    >
      <svg width="8" height="13" viewBox="0 0 8 13" aria-hidden className={left ? "rotate-180" : ""}>
        <path d="M1.5 1.5 6.5 6.5l-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
