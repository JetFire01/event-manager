"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { EventProvider, useEventDetails } from "@/components/event/EventContext";
import { EventHeader } from "@/components/event/EventHeader";
import { SectionNav } from "@/components/event/SectionNav";
import { t, useLang } from "@/lib/i18n";

// Вкладка «Событие»: шапка тусовки, полоса разделов и выбранный раздел.
export default function EventSectionsLayout({ children }: { children: React.ReactNode }) {
  const eventId = useParams().eventId as string;
  return (
    <EventProvider eventId={eventId}>
      <div className="flex flex-col gap-6">
        <Header />
        <div className="flex flex-col gap-[18px]">
          <SectionNav eventId={eventId} />
          <div className="min-w-0 flex flex-col gap-3">{children}</div>
        </div>
      </div>
    </EventProvider>
  );
}

function Header() {
  const { event, failed, refresh } = useEventDetails();
  const { lang } = useLang();
  const [retrying, setRetrying] = useState(false);
  if (!event && failed) {
    return (
      <div role="alert" className="min-h-[92px] flex flex-col items-start justify-center gap-2">
        <p className="text-[15px] text-text-primary">{t("event.loadFailed", lang)}</p>
        <button
          type="button"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await refresh();
            setRetrying(false);
          }}
          className="px-3.5 py-1 rounded-full bg-accent-soft text-accent text-[13px] font-semibold disabled:opacity-40"
        >
          {t("event.retry", lang)}
        </button>
      </div>
    );
  }
  if (!event) return <div className="h-[92px]" aria-hidden />;
  return <EventHeader event={event} onChanged={refresh} />;
}
