"use client";

import { useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { EventParticipant, useEventDetails } from "@/components/event/EventContext";
import { Card, ErrorText, Group, Row, SectionHeader } from "@/components/event/Section";
import { Segmented } from "@/components/ui/Segmented";
import { t, useLang, serverError } from "@/lib/i18n";
import { formatAmount } from "@/lib/overview";
import { settle } from "@/lib/settlement";

type Filter = "all" | "yes" | "no" | "unknown";
type Lang = "ru" | "en";

const status = (p: EventParticipant): Exclude<Filter, "all"> =>
  p.attending === "yes" ? "yes" : p.attending === "no" ? "no" : "unknown";

export default function ParticipantsPage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const { event, refresh } = useEventDetails();
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState(false);

  const balances = useMemo(() => {
    if (!event) return new Map<string, number>();
    const { people } = settle(event, event.transfers ?? []);
    return new Map(people.map((p) => [p.userId, p.remaining]));
  }, [event]);

  const title = t("section.participants", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const participants = event.participants;
  const count = (f: Filter) => (f === "all" ? participants.length : participants.filter((p) => status(p) === f).length);
  const shown = filter === "all" ? participants : participants.filter((p) => status(p) === filter);

  if (editing) {
    return (
      <>
        <SectionHeader title={title} editing onDone={() => setEditing(false)} />
        <EditParticipants lang={lang} isOrganizer={user.userId === event.createdBy} onChanged={refresh} />
      </>
    );
  }

  return (
    <>
      <SectionHeader
        title={title}
        onEdit={() => setEditing(true)}
        aside={
          <Segmented
            size="sm"
            label={title}
            value={filter}
            onChange={setFilter}
            options={(["all", "yes", "no", "unknown"] as const).map((f) => ({
              value: f,
              label: `${t(`participants.filter.${f}`, lang)} ${count(f)}`,
            }))}
          />
        }
      />
      <Card>
        <div className="px-5 pt-3 pb-2 grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.2fr)_96px] gap-4 text-xs text-text-secondary">
          <span>{t("participants.col.name", lang)}</span>
          <span>{t("participants.col.status", lang)}</span>
          <span>{t("participants.col.survey", lang)}</span>
          <span className="text-right">{t("participants.col.balance", lang)}</span>
        </div>
        {shown.map((p) => (
          <ParticipantRow key={p.id} p={p} balance={balances.get(p.userId) ?? 0} lang={lang} />
        ))}
      </Card>
    </>
  );
}

function ParticipantRow({ p, balance, lang }: { p: EventParticipant; balance: number; lang: Lang }) {
  const s = status(p);
  const dot = { yes: "bg-positive", no: "bg-text-tertiary", unknown: "bg-notice" }[s];
  const filled = !!p.surveyDoneAt; // нажал «Сохранить ответы»
  const rounded = Math.round(balance);
  return (
    <div className="ml-5 pr-5 py-[11px] grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.2fr)_96px] gap-4 items-center border-t border-border-light">
      <span className="min-w-0">
        <span className="block text-[15px] font-medium text-text-primary truncate">{p.user.nickname}</span>
        {p.user.telegramUsername && (
          <span className="block text-[13px] text-text-secondary truncate">@{p.user.telegramUsername}</span>
        )}
      </span>
      <span className="flex items-center gap-2 text-[15px] text-text-primary min-w-0">
        <span className={`flex-none w-2 h-2 rounded-full ${dot}`} />
        <span className="truncate">{t(`participants.status.${s}`, lang)}</span>
      </span>
      <span className={`text-[15px] truncate ${filled ? "text-positive" : "text-notice"}`}>
        {filled ? `✓ ${t("participants.surveyDone", lang)}` : t("participants.surveyNone", lang)}
      </span>
      <span
        className={`text-right text-[15px] font-semibold tabular-nums ${
          rounded > 0 ? "text-positive" : rounded < 0 ? "text-negative" : "text-text-tertiary"
        }`}
      >
        {rounded === 0 ? "—" : `${rounded > 0 ? "+" : ""}${formatAmount(balance)}`}
      </span>
    </div>
  );
}

function EditParticipants({
  lang,
  isOrganizer,
  onChanged,
}: {
  lang: Lang;
  isOrganizer: boolean;
  onChanged: () => Promise<void>;
}) {
  const { event } = useEventDetails();
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  if (!event) return null;

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!event || busy || !username.trim()) return;
    setBusy(true);
    setError("");
    setMessage("");
    const res = await fetch(`/api/events/${event.id}/invites`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setBusy(false);
    if (!res?.ok) {
      setError(serverError(body?.error ?? "", lang) || t("section.error", lang));
      return;
    }
    const name = body.nickname || `@${body.username}`;
    const key = ({ added: "participants.added", invited: "participants.willJoin", already: "participants.already" } as const)[
      body.status as "added" | "invited" | "already"
    ];
    setMessage(t(key, lang).replace("{name}", body.status === "invited" ? body.username : name));
    setUsername("");
    await onChanged();
  }

  async function remove(p: EventParticipant) {
    if (!event || !confirm(t("participants.removeConfirm", lang).replace("{name}", p.user.nickname))) return;
    setError("");
    setMessage("");
    const res = await fetch(`/api/events/${event.id}/participants?userId=${encodeURIComponent(p.userId)}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => ({}));
      setError(serverError(body?.error ?? "", lang) || t("section.error", lang));
      return;
    }
    await onChanged();
  }

  return (
    <>
      <Card>
        <form onSubmit={invite} className="flex items-center gap-3 pl-5 pr-3 py-2.5">
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@username"
            aria-label="@username"
            autoCapitalize="none"
            autoCorrect="off"
            className="flex-1 min-w-0 bg-transparent text-[15px] text-text-primary placeholder:text-text-tertiary outline-none"
          />
          <button
            type="submit"
            disabled={busy || !username.trim()}
            className="flex-none h-[30px] px-3.5 rounded-full bg-accent-soft text-accent text-[15px] font-semibold disabled:opacity-50"
          >
            {t("participants.invite", lang)}
          </button>
        </form>
      </Card>
      {message && <p className="mx-5 text-[13px] text-positive">{message}</p>}
      {error && <ErrorText>{error}</ErrorText>}

      <Group label={`${t("section.participants", lang)} · ${event.participants.length}`}>
        {event.participants.map((p) => (
          <Row key={p.id} label={p.user.nickname}>
            {p.userId === event.createdBy ? (
              <span className="text-[13px]">{t("participants.organizer", lang)}</span>
            ) : isOrganizer ? (
              <button type="button" onClick={() => remove(p)} className="text-destructive hover:opacity-70">
                {t("section.delete", lang)}
              </button>
            ) : null}
          </Row>
        ))}
      </Group>

      {(event.invites?.length ?? 0) > 0 && (
        <Group label={t("participants.invited", lang)}>
          {event.invites!.map((i) => (
            <Row key={i.telegramUsername} label={`@${i.telegramUsername}`} />
          ))}
        </Group>
      )}
    </>
  );
}
