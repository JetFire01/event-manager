"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { useLang, t, Lang } from "@/lib/i18n";
import { ThemeToggle, LogoutButton } from "@/components/HeaderButtons";
import { Card, CardTitle, CardDescription } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { BLOCK_TYPES, BlockType } from "@/lib/blocks";
import { TelegramAuthButton } from "@/components/TelegramAuthButton";
import { JoinEventModal } from "@/components/JoinEventModal";
import { PeoplePicker, PickedPerson } from "@/components/PeoplePicker";
import { AdminTab } from "@/components/AdminTab";
import { EventAccessFields, AccessMode, EVENT_PASSWORD_MIN } from "@/components/EventAccess";

interface TemplateData {
  id: string;
  name: string;
  blockTypes: string;
  foodNorms: string;
  equipmentItems: string;
  createdBy: string;
}

interface FoodNormProduct {
  product: string;
  quantity: string;
  unit: string;
}

interface FoodNormSubblock {
  name: string;
  items: FoodNormProduct[];
}

interface EquipmentItemTemplate {
  name: string;
  quantity: string;
  itemMode: "bring" | "buy";
}

const TEMPLATE_BLOCK_LABEL_KEYS: Record<BlockType, string> = {
  date_place: "block.datePlace",
  food: "block.food",
  menu: "block.menu",
  alcohol: "block.alcohol",
  tent: "block.tent",
  equipment: "block.equipment",
  transport: "block.transport",
  pyrotechnics: "block.pyrotechnics",
  film: "block.film",
  day_food: "block.dayFood",
  activities: "block.activities",
  afterparty: "block.afterparty",
  custom: "block.custom",
};

function blockTypeLabel(type: BlockType, lang: Lang) {
  const key = TEMPLATE_BLOCK_LABEL_KEYS[type];
  return key ? t(key as Parameters<typeof t>[0], lang) : type;
}

interface EventData {
  id: string;
  code: string | null;
  hasPassword: boolean;
  createdBy: string;
  title: string;
  description: string | null;
  startDate: string | null;
  createdAt: string;
  _count: { participants: number };
  blocks: { type: string }[];
}

interface UserData {
  id: string;
  nickname: string;
  telegramUsername: string | null;
  createdAt: string;
}

// null — сервер ответил ошибкой: показанный список не меняем.
async function loadList<T>(url: string): Promise<T[] | null> {
  const res = await fetch(url);
  return res.ok ? res.json() : null;
}

function parseList<T>(json: string | undefined): T[] {
  try {
    return json ? JSON.parse(json) : [];
  } catch {
    return [];
  }
}

export default function HomePage() {
  const { user, isLoading } = useAuth();
  const { lang, setLang } = useLang();
  const router = useRouter();
  const [tab, setTab] = useState<"events" | "users" | "settings" | "admin">("events");
  const [events, setEvents] = useState<EventData[]>([]);
  const [users, setUsers] = useState<UserData[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [pendingAction, setPendingAction] = useState<"create" | "join" | string | null>(null);
  const [deleteEventId, setDeleteEventId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  async function refreshEvents() {
    const list = await loadList<EventData>("/api/events");
    if (list) setEvents(list);
  }

  async function refreshUsers() {
    const list = await loadList<UserData>("/api/users");
    if (list) setUsers(list);
  }

  // Список зависит от пользователя: видны только свои тусовки. Ответ, пришедший
  // уже после смены пользователя, отбрасываем.
  useEffect(() => {
    let cancelled = false;
    loadList<EventData>("/api/events").then((list) => {
      if (list && !cancelled) setEvents(list);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.userId]);

  useEffect(() => {
    if (tab !== "users") return;
    let cancelled = false;
    loadList<UserData>("/api/users").then((list) => {
      if (list && !cancelled) setUsers(list);
    });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  function handleEventClick(eventId: string) {
    if (!user) {
      setPendingAction(eventId);
      setShowAuth(true);
    } else {
      enterEvent(eventId);
    }
  }

  function handleJoinClick() {
    if (!user) {
      setPendingAction("join");
      setShowAuth(true);
    } else {
      setShowJoin(true);
    }
  }

  function handleCreateClick() {
    if (!user) {
      setPendingAction("create");
      setShowAuth(true);
    } else {
      setShowCreate(true);
    }
  }

  async function enterEvent(eventId: string) {
    await fetch(`/api/events/${eventId}/participants`, { method: "POST" });
    router.push(`/event/${eventId}/statistics`);
  }

  async function confirmDeleteEvent() {
    if (!deleteEventId || !user) return;
    setDeleteError("");
    const delRes = await fetch(`/api/events/${deleteEventId}`, { method: "DELETE" });
    if (!delRes.ok) {
      setDeleteError(t("event.deleteForbidden", lang));
      return;
    }
    setDeleteEventId(null);
    refreshEvents();
  }

  function onAuthComplete() {
    setShowAuth(false);
    if (pendingAction === "create") {
      setShowCreate(true);
    } else if (pendingAction === "join") {
      setShowJoin(true);
    } else if (pendingAction) {
      enterEvent(pendingAction);
    }
    setPendingAction(null);
  }

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Без аккаунта — только экран входа.
  if (!user) {
    return (
      <div className="flex-1 flex flex-col">
        <div className="max-w-4xl w-full mx-auto px-4 py-4 flex justify-end items-center gap-3">
          <ThemeToggle />
          <button
            onClick={() => setLang(lang === "ru" ? "en" : "ru")}
            className="px-2 py-1 text-xs font-medium rounded-[8px] bg-surface text-text-secondary hover:text-text-primary transition-colors"
          >
            {lang === "ru" ? "EN" : "RU"}
          </button>
        </div>
        <div className="flex-1 flex items-center justify-center px-4 pb-20">
          <Card className="w-full max-w-sm text-center">
            <p className="text-5xl mb-3">🏕</p>
            <h1 className="text-2xl font-bold text-text-primary">{t("app.title", lang)}</h1>
            <p className="text-sm text-text-secondary mt-1 mb-6">{t("app.subtitle", lang)}</p>
            <TelegramAuthButton mode="login" onDone={() => {}} />
          </Card>
        </div>
      </div>
    );
  }

  // У админа четыре вкладки — на телефоне обычный размер не помещается.
  const tabSize = user.isAdmin ? "px-2 text-xs sm:px-4 sm:text-sm" : "px-4 text-sm";

  return (
    <div className="flex-1">
      <header className="sticky top-0 z-30 bg-surface/80 backdrop-blur-xl border-b border-border-light">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-text-primary">{t("app.title", lang)}</h1>
            <p className="text-sm text-text-secondary">{t("app.subtitle", lang)}</p>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <button
              onClick={() => setLang(lang === "ru" ? "en" : "ru")}
              className="px-2 py-1 text-xs font-medium rounded-[8px] bg-surface text-text-secondary hover:text-text-primary transition-colors"
            >
              {lang === "ru" ? "EN" : "RU"}
            </button>
            {user && (
              <span className="text-sm text-text-secondary">{user.nickname}</span>
            )}
            {tab === "events" && <LogoutButton />}
          </div>
        </div>
        <div className="max-w-4xl mx-auto px-4 pb-2 flex items-center justify-between gap-3 flex-wrap">
          <nav className="flex gap-1 bg-surface rounded-[var(--radius-apple)] p-1 w-fit">
            <button
              onClick={() => setTab("events")}
              className={`${tabSize} py-1.5 font-medium rounded-[10px] transition-all ${
                tab === "events"
                  ? "bg-surface-card text-text-primary shadow-sm"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {t("tab.events", lang)}
            </button>
            <button
              onClick={() => setTab("users")}
              className={`${tabSize} py-1.5 font-medium rounded-[10px] transition-all ${
                tab === "users"
                  ? "bg-surface-card text-text-primary shadow-sm"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {t("tab.users", lang)}
            </button>
            <button
              onClick={() => setTab("settings")}
              className={`${tabSize} py-1.5 font-medium rounded-[10px] transition-all ${
                tab === "settings"
                  ? "bg-surface-card text-text-primary shadow-sm"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {t("tab.settings", lang)}
            </button>
            {user.isAdmin && (
              <button
                onClick={() => setTab("admin")}
                className={`${tabSize} py-1.5 font-medium rounded-[10px] transition-all ${
                  tab === "admin"
                    ? "bg-surface-card text-text-primary shadow-sm"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {t("tab.admin2", lang)}
              </button>
            )}
          </nav>
          {tab === "events" && (
            <div className="flex items-center gap-2">
              <Button onClick={handleJoinClick} size="sm" variant="secondary">
                {t("join.button", lang)}
              </Button>
              <Button onClick={handleCreateClick} size="sm">
                {t("event.new", lang)}
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6">
        {tab === "events" && (
          <>
            {events.length === 0 ? (
              <div className="text-center py-20">
                <p className="text-5xl mb-4">🏕</p>
                <p className="text-lg text-text-secondary mb-1">
                  {t("event.noEvents", lang)}
                </p>
                <p className="text-sm text-text-secondary mb-5">
                  {t("event.noEventsHint", lang)}
                </p>
                <div className="flex gap-2 justify-center flex-wrap">
                  <Button onClick={handleCreateClick}>{t("event.createFirst", lang)}</Button>
                  <Button onClick={handleJoinClick} variant="secondary">
                    {t("join.button", lang)}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {events.map((event) => (
                  <Card
                    key={event.id}
                    className="cursor-pointer hover:shadow-[var(--shadow-apple-lg)] transition-shadow duration-200 relative group"
                  >
                    <div onClick={() => handleEventClick(event.id)}>
                      <CardTitle className={event.createdBy === user.userId ? "pr-16" : ""}>
                        {event.title}
                      </CardTitle>
                      {event.description && (
                        <CardDescription>{event.description}</CardDescription>
                      )}
                      <div className="flex items-center gap-2 mt-3 flex-wrap">
                        {event.code && (
                          <Badge variant="default">
                            № {event.code}
                            {event.hasPassword ? " 🔒" : ""}
                          </Badge>
                        )}
                        <Badge variant="accent">
                          {event._count.participants} {t("event.participants", lang)}
                        </Badge>
                        {event.blocks.map((b, i) => (
                          <Badge key={i} variant="default">
                            {BLOCK_TYPES[b.type as BlockType] ? blockTypeLabel(b.type as BlockType, lang) : b.type}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    {/* Удалить может только создатель. На тач-экранах нет наведения — кнопка видна всегда. */}
                    {event.createdBy === user.userId && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteEventId(event.id);
                          setDeleteError("");
                        }}
                        className="absolute top-3 right-3 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-xs text-destructive hover:underline px-2 py-1"
                      >
                        {t("event.delete", lang)}
                      </button>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "users" && (
          <UsersTab users={users} onUpdate={refreshUsers} />
        )}

        {tab === "admin" && user.isAdmin && <AdminTab />}

        {tab === "settings" && (
          <SettingsTab
            requireAuth={() => {
              if (!user) {
                setPendingAction("create");
                setShowAuth(true);
                return false;
              }
              return true;
            }}
          />
        )}
      </main>

      {/* Delete Event Modal */}
      <Modal
        open={!!deleteEventId}
        onClose={() => setDeleteEventId(null)}
        title={t("event.delete", lang)}
      >
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">
            {t("event.deleteConfirm", lang)}
          </p>
          {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}
          <div className="flex gap-2">
            <Button variant="destructive" onClick={confirmDeleteEvent}>
              {t("event.delete", lang)}
            </Button>
            <Button variant="ghost" onClick={() => setDeleteEventId(null)}>
              {t("admin.cancel", lang)}
            </Button>
          </div>
        </div>
      </Modal>

      <AuthModal
        open={showAuth}
        onClose={() => {
          setShowAuth(false);
          setPendingAction(null);
        }}
        onComplete={onAuthComplete}
      />

      <JoinEventModal
        open={showJoin}
        onClose={() => setShowJoin(false)}
        onJoined={(eventId) => {
          setShowJoin(false);
          router.push(`/event/${eventId}/survey`);
        }}
      />

      <CreateEventModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={(eventId) => {
          setShowCreate(false);
          router.push(`/event/${eventId}/admin`);
        }}
      />
    </div>
  );
}

function UsersTab({
  users,
  onUpdate,
}: {
  users: UserData[];
  onUpdate: () => void;
}) {
  const { lang } = useLang();
  const { user: currentUser, refresh } = useAuth();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [error, setError] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);

  async function saveNickname(userId: string) {
    setError("");
    if (editValue.trim().length < 2) {
      setError(t("auth.min2chars", lang));
      return;
    }
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, nickname: editValue.trim() }),
    });
    if (res.ok) {
      setEditingId(null);
      // Refresh auth state if current user changed nickname
      if (currentUser && currentUser.userId === userId) {
        await refresh();
      }
      onUpdate();
    }
  }

  async function deleteUser(userId: string) {
    if (!confirm(t("users.deleteConfirm", lang))) return;
    await fetch(`/api/users?userId=${userId}`, { method: "DELETE" });
    onUpdate();
  }

  if (users.length === 0) {
    return (
      <div className="text-center py-20">
        <p className="text-lg text-text-secondary">{t("users.noUsers", lang)}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
    {currentUser && !currentUser.telegramLinked && (
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <p className="text-sm text-text-secondary">{t("users.linkTelegramHint", lang)}</p>
          <Button size="sm" onClick={() => setLinkOpen(true)}>
            {t("users.linkTelegram", lang)}
          </Button>
        </div>
      </Card>
    )}
    <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title={t("users.linkTelegram", lang)}>
      {linkOpen && (
        <TelegramAuthButton
          mode="link"
          label={t("users.linkTelegram", lang)}
          onDone={() => {
            setLinkOpen(false);
            onUpdate();
          }}
        />
      )}
    </Modal>
    <Card>
      <CardTitle>{t("users.all", lang)} ({users.length})</CardTitle>
      <div className="mt-4 space-y-2">
        {users.map((u) => (
          <div
            key={u.id}
            className="flex items-center justify-between py-2 px-3 rounded-[8px] hover:bg-surface transition-colors group"
          >
            {editingId === u.id ? (
              <div className="flex items-center gap-2 flex-1">
                <input
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="flex-1 px-3 py-1.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/50"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveNickname(u.id);
                    if (e.key === "Escape") setEditingId(null);
                  }}
                />
                <Button
                  size="sm"
                  onClick={() => saveNickname(u.id)}
                >
                  {t("admin.save", lang)}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                  {t("admin.cancel", lang)}
                </Button>
              </div>
            ) : (
              <>
                <div>
                  <span className="font-medium text-sm">{u.nickname}</span>
                  {u.telegramUsername && (
                    <span className="text-xs text-[#229ED9] ml-2">@{u.telegramUsername}</span>
                  )}
                  <span className="text-xs text-text-tertiary ml-2">
                    {new Date(u.createdAt).toLocaleDateString(lang === "ru" ? "ru-RU" : "en-US")}
                  </span>
                </div>
                {currentUser?.userId === u.id && (
                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    className="text-xs text-accent hover:underline px-2 py-1"
                    onClick={() => {
                      setEditingId(u.id);
                      setEditValue(u.nickname);
                      setError("");
                    }}
                  >
                    {t("users.changeNickname", lang)}
                  </button>
                  <button
                    className="text-xs text-destructive hover:underline px-2 py-1"
                    onClick={() => deleteUser(u.id)}
                  >
                    {t("users.deleteUser", lang)}
                  </button>
                </div>
                )}
              </>
            )}
          </div>
        ))}
        {error && <p className="text-xs text-destructive px-3">{error}</p>}
      </div>
    </Card>
    </div>
  );
}

function AuthModal({
  open,
  onClose,
  onComplete,
}: {
  open: boolean;
  onClose: () => void;
  onComplete: () => void;
}) {
  const { lang } = useLang();
  return (
    <Modal open={open} onClose={onClose} title={t("auth.login", lang)}>
      {open && <TelegramAuthButton mode="login" onDone={onComplete} />}
    </Modal>
  );
}

function CreateEventModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (eventId: string) => void;
}) {
  const { lang } = useLang();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventTypeId, setEventTypeId] = useState("");
  const [accessMode, setAccessMode] = useState<AccessMode>("open");
  const [people, setPeople] = useState<PickedPerson[]>([]);
  const [password, setPassword] = useState("");
  const [templates, setTemplates] = useState<TemplateData[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    fetch("/api/event-templates")
      .then((r) => (r.ok ? r.json() : []))
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [open]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (title.trim().length < 2) {
      setError(t("auth.min2chars", lang));
      return;
    }
    if (accessMode === "password" && password.length < EVENT_PASSWORD_MIN) {
      setError(t("access.passwordMin", lang));
      return;
    }
    const res = await fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim() || undefined,
        eventTypeId: eventTypeId || undefined,
        password: accessMode === "password" ? password : undefined,
        invite: people.map((p) => p.username),
      }),
    });
    if (res.ok) {
      const event = await res.json();
      setTitle("");
      setDescription("");
      setEventTypeId("");
      setAccessMode("open");
      setPassword("");
      setPeople([]);
      onCreated(event.id);
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || t("event.createError", lang));
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t("event.newEvent", lang)}>
      <form onSubmit={handleCreate} className="flex flex-col gap-4">
        <Input
          label={t("event.title", lang)}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={lang === "ru" ? "IX Турслёт" : "Summer camping trip"}
          autoFocus
        />
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-text-primary">
            {t("event.description", lang)}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="..."
            rows={3}
            className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary placeholder:text-text-tertiary transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent resize-none"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-text-primary">
            {t("templates.eventTypeOptional", lang)}
          </label>
          <select
            value={eventTypeId}
            onChange={(e) => setEventTypeId(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-surface-card border border-border rounded-[var(--radius-apple)] text-text-primary transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
          >
            <option value="">{t("templates.eventTypeNone", lang)}</option>
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name}
              </option>
            ))}
          </select>
        </div>
        <PeoplePicker value={people} onChange={setPeople} />
        <EventAccessFields
          mode={accessMode}
          onModeChange={setAccessMode}
          password={password}
          onPasswordChange={setPassword}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit">{t("event.create", lang)}</Button>
      </form>
    </Modal>
  );
}

const ALL_BLOCK_TYPES: BlockType[] = [
  "date_place",
  "food",
  "menu",
  "alcohol",
  "tent",
  "equipment",
  "transport",
  "pyrotechnics",
  "film",
  "day_food",
  "activities",
  "afterparty",
  "custom",
];

function SettingsTab({ requireAuth }: { requireAuth: () => boolean }) {
  const { lang } = useLang();
  const [templates, setTemplates] = useState<TemplateData[]>([]);
  const [editing, setEditing] = useState<TemplateData | null>(null);
  const [creating, setCreating] = useState(false);

  async function refreshTemplates() {
    const list = await loadList<TemplateData>("/api/event-templates");
    if (list) setTemplates(list);
  }

  useEffect(() => {
    let cancelled = false;
    loadList<TemplateData>("/api/event-templates").then((list) => {
      if (list && !cancelled) setTemplates(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDelete(id: string) {
    if (!requireAuth()) return;
    if (!confirm(t("templates.deleteConfirm", lang))) return;
    await fetch(`/api/event-templates/${id}`, { method: "DELETE" });
    refreshTemplates();
  }

  return (
    <div className="space-y-4">
      <button
        onClick={() => {
          if (!requireAuth()) return;
          setCreating(true);
        }}
        className="text-accent hover:underline text-sm font-medium"
      >
        {t("templates.addTemplate", lang)}
      </button>

      {templates.length === 0 ? (
        <p className="text-sm text-text-secondary">{t("templates.empty", lang)}</p>
      ) : (
        <div className="space-y-2">
          {templates.map((tpl) => {
            let blockTypes: string[] = [];
            try {
              blockTypes = JSON.parse(tpl.blockTypes);
            } catch {}
            return (
              <Card key={tpl.id} className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <CardTitle>{tpl.name}</CardTitle>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {blockTypes.map((bt) => (
                      <Badge key={bt} variant="default">
                        {blockTypeLabel(bt as BlockType, lang)}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    className="text-xs text-accent hover:underline px-2 py-1"
                    onClick={() => {
                      if (!requireAuth()) return;
                      setEditing(tpl);
                    }}
                  >
                    {t("templates.edit", lang)}
                  </button>
                  <button
                    className="text-xs text-destructive hover:underline px-2 py-1"
                    onClick={() => handleDelete(tpl.id)}
                  >
                    {t("templates.delete", lang)}
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {(creating || editing) && (
        <TemplateEditorModal
          key={editing?.id ?? "new"}
          template={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            refreshTemplates();
          }}
        />
      )}
    </div>
  );
}

// Монтируется при открытии, поэтому поля берутся из шаблона один раз.
function TemplateEditorModal({
  template,
  onClose,
  onSaved,
}: {
  template: TemplateData | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { lang } = useLang();
  const [name, setName] = useState(template?.name ?? "");
  const [blockTypes, setBlockTypes] = useState(() => parseList<BlockType>(template?.blockTypes));
  const [foodNorms, setFoodNorms] = useState(() => parseList<FoodNormSubblock>(template?.foodNorms));
  const [equipmentItems, setEquipmentItems] = useState(() =>
    parseList<EquipmentItemTemplate>(template?.equipmentItems)
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function toggleBlockType(type: BlockType) {
    setBlockTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  }

  function addSubblock() {
    setFoodNorms((prev) => [...prev, { name: "", items: [] }]);
  }
  function removeSubblock(idx: number) {
    setFoodNorms((prev) => prev.filter((_, i) => i !== idx));
  }
  function updateSubblockName(idx: number, value: string) {
    setFoodNorms((prev) =>
      prev.map((sb, i) => (i === idx ? { ...sb, name: value } : sb))
    );
  }
  function addProduct(idx: number) {
    setFoodNorms((prev) =>
      prev.map((sb, i) =>
        i === idx
          ? { ...sb, items: [...sb.items, { product: "", quantity: "", unit: "" }] }
          : sb
      )
    );
  }
  function updateProduct(
    sbIdx: number,
    pIdx: number,
    field: keyof FoodNormProduct,
    value: string
  ) {
    setFoodNorms((prev) =>
      prev.map((sb, i) =>
        i === sbIdx
          ? {
              ...sb,
              items: sb.items.map((p, j) =>
                j === pIdx ? { ...p, [field]: value } : p
              ),
            }
          : sb
      )
    );
  }
  function removeProduct(sbIdx: number, pIdx: number) {
    setFoodNorms((prev) =>
      prev.map((sb, i) =>
        i === sbIdx
          ? { ...sb, items: sb.items.filter((_, j) => j !== pIdx) }
          : sb
      )
    );
  }

  function addEquipment() {
    setEquipmentItems((prev) => [...prev, { name: "", quantity: "", itemMode: "bring" }]);
  }
  function updateEquipment(
    idx: number,
    field: keyof EquipmentItemTemplate,
    value: string
  ) {
    setEquipmentItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
    );
  }
  function removeEquipment(idx: number) {
    setEquipmentItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (name.trim().length < 2) {
      setError(t("auth.min2chars", lang));
      return;
    }

    const cleanedFoodNorms = foodNorms
      .map((sb) => ({
        name: sb.name.trim(),
        items: sb.items
          .filter((p) => p.product.trim() !== "")
          .map((p) => ({
            product: p.product.trim(),
            quantity: p.quantity.trim(),
            unit: p.unit.trim(),
          })),
      }))
      .filter((sb) => sb.name !== "" || sb.items.length > 0);

    const cleanedEquipment = equipmentItems
      .filter((it) => it.name.trim() !== "")
      .map((it) => ({
        name: it.name.trim(),
        quantity: it.quantity.trim(),
        itemMode: it.itemMode,
      }));

    setSaving(true);
    const payload = {
      name: name.trim(),
      blockTypes,
      foodNorms: cleanedFoodNorms,
      equipmentItems: cleanedEquipment,
    };
    const res = template
      ? await fetch(`/api/event-templates/${template.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch("/api/event-templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
    setSaving(false);
    if (res.ok) {
      onSaved();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Error");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex p-4 bg-black/40 backdrop-blur-sm overflow-y-auto overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* m-auto, а не items-center: иначе у окна выше экрана верх недоступен. */}
      <div className="w-full max-w-lg m-auto bg-surface-card rounded-[var(--radius-apple-lg)] shadow-[var(--shadow-apple-lg)]">
        <div className="px-5 pt-5 pb-0">
          <h2 className="text-lg font-semibold text-text-primary">
            {template ? t("templates.editTitle", lang) : t("templates.newTitle", lang)}
          </h2>
        </div>
        <form onSubmit={handleSave} className="p-5 flex flex-col gap-5">
          <Input
            label={t("templates.name", lang)}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("templates.namePlaceholder", lang)}
            autoFocus
          />

          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium text-text-primary">
              {t("templates.blocks", lang)}
            </label>
            <p className="text-xs text-text-secondary">
              {t("templates.blocksHint", lang)}
            </p>
            <div className="flex flex-wrap gap-2">
              {ALL_BLOCK_TYPES.map((bt) => {
                const active = blockTypes.includes(bt);
                return (
                  <button
                    type="button"
                    key={bt}
                    onClick={() => toggleBlockType(bt)}
                    className={`px-3 py-1.5 text-xs rounded-[8px] border transition-colors ${
                      active
                        ? "bg-accent text-white border-accent"
                        : "bg-surface text-text-secondary border-border hover:text-text-primary"
                    }`}
                  >
                    {blockTypeLabel(bt, lang)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <label className="text-sm font-medium text-text-primary">
              {t("templates.foodNorms", lang)}
            </label>
            {foodNorms.map((sb, sbIdx) => (
              <div
                key={sbIdx}
                className="border border-border rounded-[var(--radius-apple)] p-3 bg-surface space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    value={sb.name}
                    onChange={(e) => updateSubblockName(sbIdx, e.target.value)}
                    placeholder={t("templates.subblockNamePlaceholder", lang)}
                    className="flex-1 px-3 py-1.5 bg-surface-card border border-border rounded-[8px] text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/50"
                  />
                  <button
                    type="button"
                    onClick={() => removeSubblock(sbIdx)}
                    className="text-xs text-destructive hover:underline px-2"
                  >
                    {t("templates.removeSubblock", lang)}
                  </button>
                </div>

                {sb.items.length > 0 && (
                  <div className="space-y-1">
                    {sb.items.map((p, pIdx) => (
                      <div key={pIdx} className="flex items-center gap-1">
                        <input
                          value={p.product}
                          onChange={(e) =>
                            updateProduct(sbIdx, pIdx, "product", e.target.value)
                          }
                          placeholder={t("templates.productPlaceholder", lang)}
                          className="flex-1 min-w-0 px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs"
                        />
                        <input
                          value={p.quantity}
                          onChange={(e) =>
                            updateProduct(sbIdx, pIdx, "quantity", e.target.value)
                          }
                          placeholder={t("templates.qty", lang)}
                          inputMode="decimal"
                          className="w-16 px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs"
                        />
                        <input
                          value={p.unit}
                          onChange={(e) =>
                            updateProduct(sbIdx, pIdx, "unit", e.target.value)
                          }
                          placeholder={t("templates.unitPlaceholder", lang)}
                          className="w-14 px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => removeProduct(sbIdx, pIdx)}
                          className="text-xs text-text-tertiary hover:text-destructive px-1"
                          title={t("templates.removeProduct", lang)}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => addProduct(sbIdx)}
                  className="text-xs text-accent hover:underline"
                >
                  {t("templates.addProduct", lang)}
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={addSubblock}
              className="text-sm text-accent hover:underline self-start"
            >
              {t("templates.addSubblock", lang)}
            </button>
          </div>

          <div className="flex flex-col gap-3">
            <label className="text-sm font-medium text-text-primary">
              {t("templates.equipment", lang)}
            </label>
            {equipmentItems.map((it, idx) => (
              <div key={idx} className="flex items-center gap-1">
                <input
                  value={it.name}
                  onChange={(e) => updateEquipment(idx, "name", e.target.value)}
                  placeholder={t("templates.equipmentNamePlaceholder", lang)}
                  className="flex-1 min-w-0 px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs"
                />
                <input
                  value={it.quantity}
                  onChange={(e) => updateEquipment(idx, "quantity", e.target.value)}
                  placeholder={t("templates.equipmentQtyPlaceholder", lang)}
                  className="w-20 px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs"
                />
                <select
                  value={it.itemMode}
                  onChange={(e) =>
                    updateEquipment(idx, "itemMode", e.target.value as "bring" | "buy")
                  }
                  className="px-2 py-1 bg-surface-card border border-border rounded-[6px] text-xs"
                >
                  <option value="bring">{t("templates.equipmentModeBring", lang)}</option>
                  <option value="buy">{t("templates.equipmentModeBuy", lang)}</option>
                </select>
                <button
                  type="button"
                  onClick={() => removeEquipment(idx)}
                  className="text-xs text-text-tertiary hover:text-destructive px-1"
                  title={t("templates.removeEquipment", lang)}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={addEquipment}
              className="text-sm text-accent hover:underline self-start"
            >
              {t("templates.addEquipment", lang)}
            </button>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={saving}>
              {t("admin.save", lang)}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("admin.cancel", lang)}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
