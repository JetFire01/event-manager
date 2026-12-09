"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useEventSync } from "@/hooks/useEventSync";
import { currencyOf, formatMoney, type Currency } from "@/lib/currency";

// Тусовка целиком, как её отдаёт GET /api/events/[id].
export interface EventClaim {
  id: string;
  claimType: string;
  data: string;
  user: { id: string; nickname: string };
}

export interface EventItem {
  id: string;
  name: string;
  data: string;
  claims: EventClaim[];
}

export interface EventBlock {
  id: string;
  type: string;
  title: string;
  config: string;
  items: EventItem[];
}

export interface EventParticipant {
  id: string;
  attending: string;
  arrivalDay: number | null;
  userId: string;
  surveyDoneAt?: string | null; // нажал «Сохранить ответы» в опроснике
  user: { id: string; nickname: string; telegramUsername?: string | null };
  surveyResponses: { blockId: string; response: string; version?: number }[];
}

export interface EventDetails {
  id: string;
  code: string | null;
  hasPassword: boolean;
  currency?: string; // BYN, USD или CHF — см. src/lib/currency.ts
  title: string;
  description: string | null;
  eventTypeId: string | null;
  createdBy: string | null;
  startDate: string | null;
  endDate: string | null;
  lastActivity: string;
  archivedAt?: string | null; // в архиве — только чтение (переводы отмечать можно)
  participants: EventParticipant[];
  blocks: EventBlock[];
  purchases?: { id: string; item: string; amount: number; buyer: { id: string; nickname: string } }[];
  invites?: { telegramUsername: string }[];
  transfers?: { id: string; fromUserId: string; toUserId: string; amount: number }[];
}

interface EventContextValue {
  event: EventDetails | null;
  failed: boolean; // первая загрузка не удалась (сервер или сеть)
  refresh: () => Promise<void>;
}

const EventContext = createContext<EventContextValue>({
  event: null,
  failed: false,
  refresh: async () => {},
});

// Данные тусовки для всех разделов вкладки «Событие»: один запрос и живое обновление
// на все страницы разделов. Нет доступа — event остаётся null (замок показывает layout выше).
// Сбой при обновлении уже загруженной тусовки не показываем: остаются прежние данные,
// а следующий опрос попробует снова.
export function EventProvider({ eventId, children }: { eventId: string; children: React.ReactNode }) {
  const [event, setEvent] = useState<EventDetails | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}`).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (data) setEvent(data);
    // 401/403/404 — нет доступа: это показывает layout выше.
    setFailed(!data && ![401, 403, 404].includes(res?.status ?? 0));
  }, [eventId]);

  useEffect(() => {
    (async () => {
      await refresh();
    })();
  }, [refresh]);

  useEventSync(eventId, { loaded: event?.lastActivity ?? null, onChange: refresh });

  return <EventContext.Provider value={{ event, failed, refresh }}>{children}</EventContext.Provider>;
}

export function useEventDetails() {
  return useContext(EventContext);
}

// Валюта тусовки для сумм в разделах.
export function useCurrency(): Currency {
  return currencyOf(useContext(EventContext).event?.currency);
}

// Сумма с кодом валюты тусовки: money(28.18) → «28.18 BYN».
export function useMoney(): (value: number) => string {
  const currency = useCurrency();
  return (value) => formatMoney(value, currency);
}
