"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import Link from "next/link";
import { MobileTabs, Tabs } from "@/components/ui/Tabs";
import { useLang, t } from "@/lib/i18n";
import { ThemeToggle } from "@/components/HeaderButtons";
import { SurveyStateContext } from "@/components/event/SurveyState";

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
  const [surveyDone, setSurveyDone] = useState<boolean | null>(null);
  const router = useRouter();
  const surveyHref = `/event/${eventId}/survey`;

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

  // При самом первом заходе тусовка открывается на опроснике (один раз, для всех).
  // Заход отмечается один раз на тусовку: сервер отвечает «первый заход» только однажды,
  // поэтому повторный запуск эффекта (в dev React запускает его дважды) ответ не теряет.
  const visitedEvent = useRef<string | null>(null);
  useEffect(() => {
    if (isLoading || !user || visitedEvent.current === eventId) return;
    visitedEvent.current = eventId;
    fetch(`/api/events/${eventId}/visit`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { firstVisit: boolean; surveyDone: boolean } | null) => {
        if (!data || visitedEvent.current !== eventId) return;
        setSurveyDone(data.surveyDone);
        if (
          data.firstVisit &&
          !data.surveyDone &&
          window.location.pathname !== surveyHref
        ) {
          router.replace(surveyHref);
        }
      })
      .catch(() => {});
  }, [eventId, isLoading, user, router, surveyHref]);

  const width = "max-w-3xl";
  // Опросник заполнен — вкладка пропадает, остаётся только «Событие» (без панели вкладок).
  const showTabs = surveyDone === false;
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
    <SurveyStateContext.Provider
      value={{ done: surveyDone, markDone: () => setSurveyDone(true) }}
    >
      <div
        className={`flex-1 flex flex-col ${showTabs ? "pb-16 sm:pb-0" : ""}`}
      >
        <header className="sticky top-0 z-30 bg-surface/80 backdrop-blur-xl border-b border-border-light">
          <div className={`${width} mx-auto px-4 py-3 flex items-center gap-4`}>
            <Link
              href="/"
              className="text-accent hover:text-accent-hover transition-colors text-sm"
            >
              {t("common.back", lang)}
            </Link>
            {showTabs && <Tabs tabs={tabs} />}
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
        {showTabs && <MobileTabs tabs={tabs} />}
        <main className={`flex-1 ${width} mx-auto w-full px-4 py-6`}>
          {allowed === false ? (
            <div className="text-center py-20">
              <p className="text-5xl mb-4">🔒</p>
              <p className="text-lg text-text-secondary mb-2">
                {t("event.noAccess", lang)}
              </p>
              <p className="text-sm text-text-secondary mb-6">
                {t("event.noAccessHint", lang)}
              </p>
              <Link href="/" className="text-accent hover:underline">
                {t("common.back", lang)}
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </SurveyStateContext.Provider>
  );
}
