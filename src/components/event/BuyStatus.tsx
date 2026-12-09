"use client";

import { t } from "@/lib/i18n";

type Lang = "ru" | "en";

// Статус покупки или напитка: «✓ куплено», «Куплю» (никто не покупает), «Купил» (покупаю я)
// или «не куплено» (покупает другой).
export function BuyStatus({
  row,
  me,
  lang,
  onTake,
  onBought,
}: {
  row: { bought: boolean; buyer: string; buyerId: string };
  me: string;
  lang: Lang;
  onTake: () => void;
  onBought: () => void;
}) {
  const pill = "px-3.5 py-1 rounded-full bg-accent-soft text-accent text-[13px] font-semibold whitespace-nowrap";
  if (row.bought)
    return <span className="text-[13px] font-semibold text-positive whitespace-nowrap">✓ {t("food.bought", lang)}</span>;
  if (!row.buyer)
    return (
      <button type="button" onClick={onTake} className={pill}>
        {t("food.take", lang)}
      </button>
    );
  if (row.buyerId === me)
    return (
      <button type="button" onClick={onBought} className={pill}>
        {t("food.markBought", lang)}
      </button>
    );
  return <span className="text-[13px] font-semibold text-notice whitespace-nowrap">{t("food.notBought", lang)}</span>;
}
