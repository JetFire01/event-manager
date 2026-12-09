"use client";

import { ReactNode, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useEventDetails, useMoney } from "@/components/event/EventContext";
import { Card, EmptyCard, ErrorText, GroupLabel, NoticeBar, SectionHeader } from "@/components/event/Section";
import { useItemActions } from "@/components/event/useItemActions";
import { plural, t, useLang } from "@/lib/i18n";
import { PlanRow, settle } from "@/lib/settlement";
import { Expense, expenses } from "@/lib/expenses";
import { eventApi } from "@/lib/event-api";

type Lang = "ru" | "en";
const SHOWN = 6;

export default function MoneyPage() {
  const fmt = useMoney();
  const { lang } = useLang();
  const { user } = useAuth();
  const { event } = useEventDetails();
  const [allRows, setAllRows] = useState(false);
  const [allExpenses, setAllExpenses] = useState(false);
  const [busy, setBusy] = useState(false);
  const actions = useItemActions();
  const title = t("section.money", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const me = user.userId;
  const plan = settle(event, event.transfers ?? []);
  const name = (id: string) =>
    plan.people.find((p) => p.userId === id)?.nickname ??
    event.participants.find((p) => p.user.id === id)?.user.nickname ??
    "?";
  const mine = plan.people.find((p) => p.userId === me);
  const rows = [...plan.pending, ...plan.done];
  // Свои переводы — наверху.
  const involvesMe = (r: PlanRow) => r.fromUserId === me || r.toUserId === me;
  const sorted = [...rows.filter(involvesMe), ...rows.filter((r) => !involvesMe(r))];
  const shownRows = allRows ? sorted : sorted.slice(0, SHOWN);
  const list = expenses(event);
  const shownExpenses = allExpenses ? list : list.slice(0, SHOWN);
  const balanceTone =
    mine && mine.remaining < -0.005 ? "text-negative" : mine && mine.remaining > 0.005 ? "text-positive" : "";

  return (
    <>
      <SectionHeader title={title} />
      {actions.error && <ErrorText>{actions.error}</ErrorText>}
      <Card className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Tile label={t("money.spent", lang)} value={fmt(plan.totalSpent)} />
        <Tile
          label={t("money.balance", lang)}
          tone={balanceTone}
          value={mine ? fmt(mine.remaining) : "—"}
          sub={
            mine
              ? `${t("money.paid", lang)} ${fmt(mine.paid)} · ${t("money.share", lang)} ${fmt(mine.share)}`
              : t("money.notGoing", lang)
          }
        />
        <Tile
          label={t("money.transfers", lang)}
          value={rows.length ? `${plan.done.length} ${t("items.of", lang)} ${rows.length}` : "—"}
          sub={
            plan.pending.length
              ? `${t("money.waiting", lang)} ${plan.pending.length}`
              : rows.length
                ? t("money.allDone", lang)
                : t("money.nothingToSend", lang)
          }
        />
      </Card>

      {Math.abs(plan.unallocated) >= 0.01 && (
        <NoticeBar title={`${t("money.unallocated", lang)} · ${fmt(Math.abs(plan.unallocated))}`}>
          {t("money.unallocatedHint", lang)}
        </NoticeBar>
      )}

      {rows.length > 0 && (
        <>
          <GroupLabel>{t("money.whoToWhom", lang)}</GroupLabel>
          <Card>
            {shownRows.map((r) => (
              <TransferRow
                key={r.transferId ?? `${r.fromUserId}→${r.toUserId}`}
                row={r}
                from={name(r.fromUserId)}
                to={name(r.toUserId)}
                me={me}
                organizer={event.createdBy === me}
                lang={lang}
                onSent={async () => {
                  // Двойное нажатие не должно отметить перевод дважды.
                  if (busy) return;
                  setBusy(true);
                  await actions.run(() => eventApi.addTransfer(event.id, r.toUserId, r.amount));
                  setBusy(false);
                }}
                onUndo={() => {
                  if (r.transferId && confirm(t("money.undoConfirm", lang)))
                    actions.run(() => eventApi.deleteTransfer(event.id, r.transferId!));
                }}
              />
            ))}
            {sorted.length > SHOWN && (
              <ShowAll onClick={() => setAllRows(!allRows)}>
                {allRows
                  ? t("money.collapse", lang)
                  : `${t("money.all", lang)} ${plural(sorted.length, lang, ["перевод", "перевода", "переводов"], ["transfer", "transfers"])}`}
              </ShowAll>
            )}
          </Card>
        </>
      )}

      <GroupLabel>{`${t("money.expenses", lang)} · ${list.length}`}</GroupLabel>
      {list.length === 0 ? (
        <EmptyCard>{t("money.noExpenses", lang)}</EmptyCard>
      ) : (
        <Card>
          {shownExpenses.map((e) => (
            <div
              key={e.id}
              className="ml-5 pr-5 py-2.5 flex items-center justify-between gap-4 border-t border-border-light first:border-t-0"
            >
              <span className="min-w-0">
                <span className="block text-[15px] text-text-primary break-words">
                  {e.id.endsWith(":fuel") ? `${t("money.fuel", lang)} · ${e.name}` : e.name}
                </span>
                <span className="block text-[13px] text-text-secondary break-words">
                  {expenseSub(e, lang)}
                </span>
              </span>
              <span className="flex-none text-[15px] font-semibold text-text-primary tabular-nums">
                {fmt(e.amount)}
              </span>
            </div>
          ))}
          {list.length > SHOWN && (
            <ShowAll onClick={() => setAllExpenses(!allExpenses)}>
              {allExpenses
                ? t("money.collapse", lang)
                : `${t("money.all", lang)} ${plural(list.length, lang, ["расход", "расхода", "расходов"], ["expense", "expenses"])}`}
            </ShowAll>
          )}
        </Card>
      )}
    </>
  );
}

function Tile({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 bg-surface rounded-[var(--radius-apple)] px-3 py-2.5">
      <div className="text-xs text-text-secondary">{label}</div>
      <div className={`mt-0.5 text-[22px] font-bold tabular-nums truncate ${tone || "text-text-primary"}`}>{value}</div>
      {sub && <div className="text-[13px] text-text-secondary break-words">{sub}</div>}
    </div>
  );
}

function ShowAll({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <div className="ml-5 pr-5 py-2.5 border-t border-border-light">
      <button type="button" onClick={onClick} className="text-[15px] text-accent hover:opacity-70">
        {children}
      </button>
    </div>
  );
}

function TransferRow({
  row,
  from,
  to,
  me,
  organizer,
  lang,
  onSent,
  onUndo,
}: {
  row: PlanRow;
  from: string;
  to: string;
  me: string;
  organizer: boolean;
  lang: Lang;
  onSent: () => void;
  onUndo: () => void;
}) {
  const done = !!row.transferId;
  const fmt = useMoney();
  const canUndo = done && (organizer || row.fromUserId === me || row.toUserId === me);
  let status;
  if (done)
    status = canUndo ? (
      <button
        type="button"
        onClick={onUndo}
        title={t("money.undo", lang)}
        className="text-[13px] font-semibold text-positive hover:opacity-70"
      >
        ✓ {t("money.sent", lang)}
      </button>
    ) : (
      <span className="text-[13px] font-semibold text-positive">✓ {t("money.sent", lang)}</span>
    );
  else if (row.fromUserId === me)
    status = (
      <button
        type="button"
        onClick={onSent}
        className="px-3.5 py-1 rounded-full bg-accent-soft text-accent text-[13px] font-semibold"
      >
        {t("money.iSent", lang)}
      </button>
    );
  else status = <span className="text-[13px] font-semibold text-notice">{t("money.waitingOne", lang)}</span>;

  return (
    // На телефоне статус — под суммой, иначе имена не помещаются; шире — отдельной колонкой.
    <div className="ml-5 pr-5 py-2.5 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_7.5rem] gap-x-4 items-center border-t border-border-light first:border-t-0">
      <span className="min-w-0 text-[15px] text-text-primary break-words">
        {from} → {to}
      </span>
      <span className="flex flex-col items-end gap-1 sm:contents">
        <span className="whitespace-nowrap text-[15px] font-semibold text-text-primary tabular-nums">{fmt(row.amount)}</span>
        <span className="sm:justify-self-end">{status}</span>
      </span>
    </div>
  );
}

function expenseSub(e: Expense, lang: Lang): string {
  const payer = e.payer ? `${t("money.paidBy", lang)} ${e.payer}` : t("money.noPayer", lang);
  const people = (n: number) => plural(n, lang, ["участника", "участников", "участников"], ["person", "people"]);
  const split = {
    byDays: t("money.splitByDays", lang),
    all: t("money.splitAll", lang),
    drinkers: t("money.splitDrinkers", lang),
    optIn: e.count ? `${t("money.splitOn", lang)} ${people(e.count)}` : t("money.splitNobody", lang),
    car: e.count ? `${t("money.splitOn", lang)} ${people(e.count)}` : t("money.splitNobody", lang),
    // «пополам: туда — на 4 участников, обратно — на 3 участников»
    roundTrip: `${t("money.splitHalves", lang)}: ${[
      [t("transport.there", lang), e.count],
      [t("transport.back", lang), e.countBack ?? 0],
    ]
      .map(([dir, n]) => `${String(dir).toLowerCase()} — ${n ? `${t("money.splitOnShort", lang)} ${people(Number(n))}` : t("money.nobody", lang)}`)
      .join(", ")}`,
    none: t("money.splitNone", lang),
  }[e.split];
  return `${payer} · ${split}`;
}
