// Разделы вкладки «Событие»: у каждого своя страница /event/<id>/<slug>.
// Порядок — порядок в полосе навигации.
export const EVENT_SECTIONS = [
  { slug: "overview", labelKey: "section.overview" },
  { slug: "packing", labelKey: "section.packing" },
  { slug: "participants", labelKey: "section.participants" },
  { slug: "dates", labelKey: "section.dates" },
  { slug: "transport", labelKey: "section.transport" },
  { slug: "lodging", labelKey: "section.lodging" },
  { slug: "items", labelKey: "section.items" },
  { slug: "food", labelKey: "section.food" },
  { slug: "activities", labelKey: "section.activities" },
  { slug: "money", labelKey: "section.money" },
  { slug: "notes", labelKey: "section.notes" },
] as const;

export type EventSectionSlug = (typeof EVENT_SECTIONS)[number]["slug"];

export function isEventSection(slug: string): slug is EventSectionSlug {
  return EVENT_SECTIONS.some((s) => s.slug === slug);
}

export function sectionHref(eventId: string, slug: EventSectionSlug): string {
  return `/event/${eventId}/${slug}`;
}
