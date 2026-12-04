"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import Link from "next/link";
import { MobileTabs, Tabs } from "@/components/ui/Tabs";
import { useLang, t } from "@/lib/i18n";
import { ThemeToggle } from "@/components/HeaderButtons";

export default function EventLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const eventId = params.eventId as string;
  const { lang, setLang } = useLang();
  const { user, isLoading } = useAuth();
  // null — проверяем; true — участник; false — нет доступа / не найдено
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    if (isLoading) return;
    let cancelled = false;
    fetch(`/api/events/${eventId}/sync`)
      .then((r) => {
        if (!cancelled) setAllowed(r.ok);
      })
      .catch(() => {
        if (!cancelled) setAllowed(true); // сеть моргнула — не блокируем
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, isLoading, user?.userId]);

  const width = "max-w-3xl";
  const surveyHref = `/event/${eventId}/survey`;
  const tabs = [
    {
      label: t("tab.event", lang),
      href: `/event/${eventId}/overview`,
      // Все разделы — внутри «События».
      isActive: (pathname: string) => pathname !== surveyHref,
    },
    { label: t("tab.survey", lang), href: surveyHref },
  ];

  return (
    <div className="flex-1 flex flex-col pb-16 sm:pb-0">
      <header className="sticky top-0 z-30 bg-surface/80 backdrop-blur-xl border-b border-border-light">
        <div className={`${width} mx-auto px-4 py-3 flex items-center gap-4`}>
          <Link
            href="/"
            className="text-accent hover:text-accent-hover transition-colors text-sm"
          >
            {t("common.back", lang)}
          </Link>
          <Tabs tabs={tabs} />
          <div className="flex items-center gap-2 ml-auto">
            <ThemeToggle />
            <button
              onClick={() => setLang(lang === "ru" ? "en" : "ru")}
              className="px-2 py-1 text-xs font-medium rounded-[8px] bg-surface text-text-secondary hover:text-text-primary transition-colors"
            >
              {lang === "ru" ? "EN" : "RU"}
            </button>
          </div>
        </div>
      </header>
      <MobileTabs tabs={tabs} />
      <main className={`flex-1 ${width} mx-auto w-full px-4 py-6`}>
        {allowed === false ? (
          <div className="text-center py-20">
            <p className="text-5xl mb-4">🔒</p>
            <p className="text-lg text-text-secondary mb-2">{t("event.noAccess", lang)}</p>
            <p className="text-sm text-text-secondary mb-6">{t("event.noAccessHint", lang)}</p>
            <Link href="/" className="text-accent hover:underline">
              {t("common.back", lang)}
            </Link>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
