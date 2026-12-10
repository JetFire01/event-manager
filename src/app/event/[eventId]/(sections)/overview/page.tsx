"use client";

import Link from "next/link";
import { useRef } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useEventDetails, useMoney } from "@/components/event/EventContext";
import { OverviewAccess } from "@/components/event/OverviewAccess";
import { ErrorText, Group, Row, SectionHeader } from "@/components/event/Section";
import { useItemActions } from "@/components/event/useItemActions";
import { Segmented } from "@/components/ui/Segmented";
import { eventApi } from "@/lib/event-api";
import { blockTitle, plural, t, useLang, type TranslationKey } from "@/lib/i18n";
import { sectionHref } from "@/lib/event-sections";
import { buildOverview, formatDateRange, OverviewData } from "@/lib/overview";
import { currencyOf } from "@/lib/currency";

type Lang = "ru" | "en";

export default function OverviewPage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const { event, refresh } = useEventDetails();
  const actions = useItemActions();
  const sending = useRef(false);
  if (!event || !user) return <SectionTitle lang={lang} />;

  const data = buildOverview(event, user.userId);
  const href = (slug: Parameters<typeof sectionHref>[1]) => sectionHref(event.id, slug);

  return (
    <>
      <SectionTitle lang={lang} />
      <OverviewAccess
        eventId={event.id}
        code={event.code}
        hasPassword={event.hasPassword}
        currency={currencyOf(event.currency)}
        canEdit={user.userId === event.createdBy}
        archived={!!event.archivedAt}
        onChanged={refresh}
      />
      {data && (
        <section className="bg-surface-card rounded-2xl shadow-apple p-5" data-card="me">
          <AboutMe
            data={data}
            lang={lang}
            nickname={user.nickname}
            username={user.telegramUsername ?? undefined}
            onAttending={
              event.archivedAt ? undefined : (v) => actions.run(() => eventApi.setAttending(event.id, v))
            }
          />
          {actions.error && <ErrorText>{actions.error}</ErrorText>}
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Tile href={href("transport")} label={t("overview.tile.transport", lang)}>
              {data.ride?.name || (data.selfTravel ? t("overview.selfTravel", lang) : "—")}
            </Tile>
            <Tile href={href("lodging")} label={t("overview.tile.lodging", lang)}>
              {data.tent?.name || "—"}
            </Tile>
            <Tile href={href("items")} label={t("overview.tile.items", lang)}>
              {data.bring.length
                ? plural(data.bring.length, lang, ["вещь", "вещи", "вещей"], ["item", "items"])
                : "—"}
            </Tile>
            <BalanceTile href={href("money")} balance={data.money?.balance} lang={lang} />
          </div>
        </section>
      )}
      {data && (
        <MyGroups
          data={data}
          lang={lang}
          onSent={async (toUserId, amount) => {
            // Двойное нажатие не должно отметить перевод дважды.
            if (sending.current) return;
            sending.current = true;
            await actions.run(() => eventApi.addTransfer(event.id, toUserId, amount));
            sending.current = false;
          }}
        />
      )}
    </>
  );
}

function SectionTitle({ lang }: { lang: Lang }) {
  return <SectionHeader title={t("section.overview", lang)} />;
}

function AboutMe({
  data,
  lang,
  nickname,
  username,
  onAttending,
}: {
  data: OverviewData;
  lang: Lang;
  nickname: string;
  username?: string;
  onAttending?: (value: "yes" | "no") => void; // нет — тусовка в архиве, только показываем
}) {
  const range = data.dates ? formatDateRange(data.dates.start, data.dates.end, lang) : "";
  const headline =
    data.attending === "yes"
      ? [t("overview.youGo", lang), range].filter(Boolean).join(" ")
      : data.attending === "no"
        ? t("overview.youDontGo", lang)
        : t("overview.waitingAnswer", lang);
  const badge = {
    yes: "bg-positive-soft text-positive",
    no: "bg-surface text-text-secondary",
    unknown: "bg-notice-soft text-notice",
  }[data.attending];

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] text-text-secondary truncate">
          {username ? `${nickname} · @${username}` : nickname}
        </div>
        <div className="mt-0.5 text-xl font-bold tracking-[-0.01em] text-text-primary">{headline}</div>
      </div>
      {onAttending ? (
        // Свой ответ «еду / не еду» меняют здесь (опросник проходят один раз).
        <Segmented<"yes" | "no" | "unknown">
          size="sm"
          label={t("overview.attendingLabel", lang)}
          value={data.attending}
          onChange={(v) => v !== "unknown" && v !== data.attending && onAttending(v)}
          options={[
            { value: "yes", label: t("overview.attending.yes", lang) },
            { value: "no", label: t("overview.attending.no", lang) },
          ]}
        />
      ) : (
        <span className={`flex-none px-2.5 py-[3px] rounded-full text-[13px] font-semibold ${badge}`}>
          {t(`overview.attending.${data.attending}`, lang)}
        </span>
      )}
    </div>
  );
}

function Tile({
  href,
  label,
  tone = "",
  children,
}: {
  href: string;
  label: string;
  tone?: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className="min-w-0 bg-surface rounded-[var(--radius-apple)] p-3">
      <div className="text-xs text-text-secondary">{label}</div>
      <div className={`mt-0.5 text-[15px] font-semibold truncate ${tone || "text-text-primary"}`}>
        {children}
      </div>
    </Link>
  );
}

// «Должны +1107,38» (зелёным) / «Должен −1107,38» (красным); в ноль — «Баланс 0».
function BalanceTile({ href, balance, lang }: { href: string; balance?: number; lang: Lang }) {
  const fmt = useMoney();
  const owed = balance !== undefined && balance > 0.005;
  const owe = balance !== undefined && balance < -0.005;
  const label = owed ? "overview.tile.owedToMe" : owe ? "overview.tile.iOwe" : "overview.tile.balance";
  return (
    <Tile href={href} label={t(label, lang)} tone={owed ? "text-positive" : owe ? "text-negative" : ""}>
      {balance === undefined ? "—" : `${owed ? "+" : ""}${fmt(balance)}`}
    </Tile>
  );
}

const seats = (s: { taken: number; total: number }, lang: Lang) =>
  `${s.taken} ${lang === "ru" ? "из" : "of"} ${plural(s.total, lang, ["места", "мест", "мест"], ["seat", "seats"])}`;

const joined = (...parts: string[]) => parts.filter(Boolean).join(" · ");

// Подпись «откуда» у расходов и активностей — название раздела, а не старое название блока
// («Палатки и ночлег» → «Ночлег», «Материалы и оснастка» → «Вещи», «События и мероприятия» → «Активности»).
const SECTION_OF_BLOCK: Record<string, TranslationKey> = {
  tent: "section.lodging",
  equipment: "section.items",
  activities: "section.activities",
};
const source = (type: string, title: string, lang: Lang) =>
  SECTION_OF_BLOCK[type] ? t(SECTION_OF_BLOCK[type], lang) : blockTitle(type, title, lang);

// Перевод из плана «кто кому» со статусом, как в «Деньгах»: «ждём» или «✓ переведено»;
// если перевожу я — вместо «ждём» кнопка «Перевёл».
// Сумма — серая, у правого края, как в остальных строках; статус — колонкой слева от неё.
function TransferRow({
  label,
  amount,
  sent,
  lang,
  onSent,
}: {
  label: string;
  amount: number;
  sent: boolean;
  lang: Lang;
  onSent?: () => void;
}) {
  const fmt = useMoney();
  return (
    <Row label={label}>
      <span className="flex items-center justify-end gap-3 sm:gap-4">
        <span className={`flex-none w-[6.5rem] whitespace-nowrap text-left text-[13px] font-semibold ${sent ? "text-positive" : "text-notice"}`}>
          {sent ? (
            `✓ ${t("money.sent", lang)}`
          ) : onSent ? (
            <button
              type="button"
              onClick={onSent}
              className="px-3.5 py-1 rounded-full bg-accent-soft text-accent text-[13px] font-semibold"
            >
              {t("overview.iSent", lang)}
            </button>
          ) : (
            t("money.waitingOne", lang)
          )}
        </span>
        <span className="flex-none min-w-[5.5rem] sm:min-w-[7rem] whitespace-nowrap tabular-nums">{fmt(amount)}</span>
      </span>
    </Row>
  );
}

function MyGroups({
  data,
  lang,
  onSent,
}: {
  data: OverviewData;
  lang: Lang;
  onSent: (toUserId: string, amount: number) => void;
}) {
  const fmt = useMoney();
  const date = (d: string) => (d ? formatDateRange(d, d, lang) : "");
  const { ride, tent, money } = data;

  return (
    <>
      {(ride || data.selfTravel) && (
        <Group label={t("overview.road", lang)}>
          {ride ? (
            <>
              <Row label={t(ride.driving ? "overview.driving" : "overview.ride", lang)}>
                {joined(ride.name, date(ride.departureDate))}
              </Row>
              {(ride.companions.length > 0 || ride.seats) && (
                <Row label={t("overview.rideWith", lang)}>
                  {joined(
                    ride.companions.join(", ") || t("overview.alone", lang),
                    ride.seats ? seats(ride.seats, lang) : ""
                  )}
                </Row>
              )}
            </>
          ) : (
            <Row label={t("overview.tile.transport", lang)}>{t("overview.selfTravel", lang)}</Row>
          )}
        </Group>
      )}

      {tent && (
        <Group label={t("section.lodging", lang)}>
          <Row label={tent.name}>{seats(tent.spots, lang)}</Row>
          {tent.neighbours.length > 0 && (
            <Row label={t("overview.tentmates", lang)}>{tent.neighbours.join(", ")}</Row>
          )}
        </Group>
      )}

      {data.buy.length > 0 && (
        <Group label={t("overview.buy", lang)}>
          {data.buy.map((item, i) => (
            <Row
              key={i}
              label={joined(item.name, item.quantity)}
              sub={source(item.blockType, item.blockTitle, lang)}
            >
              {item.cost ? fmt(item.cost) : ""}
            </Row>
          ))}
        </Group>
      )}

      {(data.activities.length > 0 || data.otherActivities > 0) && (
        <Group label={t("overview.activities", lang)}>
          {data.activities.map((a, i) => (
            <Row key={i} label={a.name} sub={source(a.blockType, a.blockTitle, lang)}>
              {a.costPerPerson ? fmt(a.costPerPerson) : ""}
            </Row>
          ))}
          {data.otherActivities > 0 && (
            <Row label={t("overview.moreActivities", lang).replace("{n}", String(data.otherActivities))}>
              {t("overview.withoutYou", lang)}
            </Row>
          )}
        </Group>
      )}

      {money && (money.iOwe.length > 0 || money.owedToMe.length > 0 || money.paid > 0 || money.share > 0) && (
        <Group label={t("overview.money", lang)}>
          {money.iOwe.map((d, i) => (
            <TransferRow
              key={`to-${i}`}
              label={t("overview.youTo", lang).replace("{name}", d.to)}
              amount={d.amount}
              sent={d.sent}
              lang={lang}
              onSent={() => onSent(d.toUserId, d.amount)}
            />
          ))}
          {money.owedToMe.map((d, i) => (
            <TransferRow
              key={`from-${i}`}
              label={t("overview.toYou", lang).replace("{name}", d.from)}
              amount={d.amount}
              sent={d.sent}
              lang={lang}
            />
          ))}
          {money.paid > 0 && <Row label={t("overview.paid", lang)}>{fmt(money.paid)}</Row>}
          {money.share > 0 && <Row label={t("overview.share", lang)}>{fmt(money.share)}</Row>}
        </Group>
      )}
    </>
  );
}
