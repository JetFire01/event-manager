// Раздел «Заметки»: позиции блока afterparty, текст — в названии позиции
// (его же читает ИИ-список покупок для следующих тусовок того же типа).
interface Item {
  id: string;
  name: string;
  data: string;
}
export interface NotesEvent {
  blocks: { id: string; type: string; items: Item[] }[];
  participants: { user: { id: string; nickname: string } }[];
}

export interface Note {
  id: string;
  blockId: string;
  text: string;
  authorId: string;
  author: string;
}

function parse(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function notes(event: NotesEvent): Note[] {
  const names = new Map(event.participants.map((p) => [p.user.id, p.user.nickname]));
  return event.blocks
    .filter((b) => b.type === "afterparty")
    .flatMap((b) =>
      b.items.map((item) => {
        const authorId = parse(item.data).authorUserId;
        const id = typeof authorId === "string" ? authorId : "";
        return { id: item.id, blockId: b.id, text: item.name, authorId: id, author: names.get(id) ?? "" };
      })
    );
}
