// Запросы страниц вкладки «Событие» к API тусовки. Ошибка — текст из ответа сервера.
export type ApiResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export async function callApi<T = unknown>(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown
): Promise<ApiResult<T>> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => ({}));
  if (!res?.ok) return { ok: false, error: (data && data.error) || "" };
  return { ok: true, data: data as T };
}

const items = (eventId: string, blockId: string) => `/api/events/${eventId}/blocks/${blockId}/items`;

export const eventApi = {
  addItem: (eventId: string, blockId: string, name: string, data: Record<string, unknown>) =>
    callApi(items(eventId, blockId), "POST", { name, data }),
  updateItem: (eventId: string, blockId: string, itemId: string, name: string, data: Record<string, unknown>) =>
    callApi(items(eventId, blockId), "PATCH", { itemId, name, data }),
  deleteItem: (eventId: string, blockId: string, itemId: string) =>
    callApi(`${items(eventId, blockId)}?itemId=${encodeURIComponent(itemId)}`, "DELETE"),
  // Новый порядок строк блока: все id строк блока по порядку.
  reorderItems: (eventId: string, blockId: string, itemIds: string[]) =>
    callApi(`${items(eventId, blockId)}/order`, "PUT", { itemIds }),
  addBlock: (eventId: string, type: string, title: string) =>
    callApi<{ id: string }>(`/api/events/${eventId}/blocks`, "POST", { type, title }),
  updateConfig: (eventId: string, blockId: string, config: Record<string, unknown>) =>
    callApi(items(eventId, blockId), "PATCH", { updateBlock: true, config }),
  claim: (eventId: string, blockItemId: string, claimType: string, data?: Record<string, unknown>) =>
    callApi(`/api/events/${eventId}/claims`, "POST", { blockItemId, claimType, data }),
  unclaim: (eventId: string, claimId: string) =>
    callApi(`/api/events/${eventId}/claims?claimId=${encodeURIComponent(claimId)}`, "DELETE"),
  addTransfer: (eventId: string, toUserId: string, amount: number) =>
    callApi(`/api/events/${eventId}/transfers`, "POST", { toUserId, amount }),
  deleteTransfer: (eventId: string, transferId: string) =>
    callApi(`/api/events/${eventId}/transfers?transferId=${encodeURIComponent(transferId)}`, "DELETE"),
  // Свой ответ «еду / не еду» (раньше — только в опроснике).
  setAttending: (eventId: string, attending: "yes" | "no") =>
    callApi(`/api/events/${eventId}/responses`, "PUT", { attending }),
};

// Свой ответ на раздел, как в опроснике. expectedVersion — версия, на которой основана правка
// (0 — ответа ещё нет). Если ответ изменили параллельно — conflict и то, что сейчас на сервере.
export async function saveMyResponse(
  eventId: string,
  blockId: string,
  response: Record<string, unknown>,
  expectedVersion: number
): Promise<
  | { ok: true; version: number }
  | { ok: false; error: string; current?: { response: Record<string, unknown>; version: number } }
> {
  const res = await fetch(`/api/events/${eventId}/responses`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ blockId, response, expectedVersion }),
  }).catch(() => null);
  const data = await res?.json().catch(() => ({}));
  if (res?.ok) return { ok: true, version: data.version };
  return { ok: false, error: (data && data.error) || "", current: data?.current ?? undefined };
}

export function parseJson(json: string | null | undefined): Record<string, unknown> {
  try {
    const value = JSON.parse(json || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
