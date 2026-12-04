"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useLang, t } from "@/lib/i18n";
import { EVENT_SECTIONS, sectionHref } from "@/lib/event-sections";

// Полоса разделов вкладки «Событие». Не помещается — листается вбок.
export function SectionNav({ eventId }: { eventId: string }) {
  const { lang } = useLang();
  const pathname = usePathname();
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Активный раздел должен быть виден и на узком экране.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav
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
  );
}
