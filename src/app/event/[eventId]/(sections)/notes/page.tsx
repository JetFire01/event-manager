"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useEventDetails } from "@/components/event/EventContext";
import { Card, EmptyCard, ErrorText, GroupLabel, SectionHeader } from "@/components/event/Section";
import { TextAreaField } from "@/components/event/Fields";
import { useItemActions } from "@/components/event/useItemActions";
import { Sheet, SheetGroup } from "@/components/ui/Sheet";
import { t, useLang } from "@/lib/i18n";
import { notes } from "@/lib/notes";

export default function NotesPage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const { event } = useEventDetails();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const actions = useItemActions();
  const title = t("notes.title", lang);
  if (!event || !user) return <SectionHeader title={title} />;

  const block = event.blocks.find((b) => b.type === "afterparty");
  const list = notes(event);
  const me = user.userId;
  const organizer = event.createdBy === me;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-[22px] font-bold tracking-[-0.01em] text-text-primary">{title}</h2>
        {block && (
          <button
            type="button"
            onClick={() => {
              actions.setError("");
              setText("");
              setAdding(true);
            }}
            className="text-[15px] text-accent hover:opacity-70"
          >
            + {t("notes.note", lang)}
          </button>
        )}
      </div>
      {!adding && actions.error && <ErrorText>{actions.error}</ErrorText>}
      {list.length > 0 ? (
        <>
          <GroupLabel>{`${t("notes.notes", lang)} · ${list.length}`}</GroupLabel>
          {list.map((note) => (
            <Card key={note.id}>
              <div className="px-5 py-3.5 flex items-center justify-between gap-4">
                <span className="min-w-0">
                  <span className="block text-[15px] text-text-primary whitespace-pre-line break-words">{note.text}</span>
                  {note.author && <span className="block mt-1 text-[13px] text-text-secondary">{note.author}</span>}
                </span>
                {(organizer || note.authorId === me) && (
                  <button
                    type="button"
                    onClick={() => actions.remove(note.blockId, note.id, note.text.slice(0, 40))}
                    className="flex-none text-[15px] text-destructive hover:opacity-70"
                  >
                    {t("section.delete", lang)}
                  </button>
                )}
              </div>
            </Card>
          ))}
        </>
      ) : (
        <EmptyCard>{t("notes.empty", lang)}</EmptyCard>
      )}
      {adding && block && (
        <Sheet
          title={t("notes.new", lang)}
          cancelLabel={t("section.cancel", lang)}
          saveLabel={t("section.add", lang)}
          onClose={() => {
            setAdding(false);
            actions.setError("");
          }}
          onSave={async () => {
            if (!text.trim()) return;
            if (await actions.save(block.id, undefined, text.trim(), {})) setAdding(false);
          }}
          saving={actions.saving}
          error={actions.error}
        >
          <SheetGroup>
            <TextAreaField
              label={t("notes.new", lang)}
              value={text}
              onChange={setText}
              autoFocus
              placeholder={t("notes.placeholder", lang)}
            />
          </SheetGroup>
        </Sheet>
      )}
    </>
  );
}
