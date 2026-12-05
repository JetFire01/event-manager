// Шаблон события: место по умолчанию. Тип тусовки (шаблон) выбирается один раз — при
// создании; место из шаблона подставляется в поле «Место» окна «Новая тусовка».

export const TEMPLATE_PLACE_MAX = 200;
export const PLACE_ERROR = `Место — не длиннее ${TEMPLATE_PLACE_MAX} символов`;

// Пусто → null; не строка или слишком длинное → undefined (ошибка).
export function templatePlace(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text.length > TEMPLATE_PLACE_MAX) return undefined;
  return text || null;
}
