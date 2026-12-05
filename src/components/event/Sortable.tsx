"use client";

import { ReactNode, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

// Список, строки которого перетаскивают за ☰ — мышью и пальцем (pointer events), а с
// клавиатуры — стрелками ↑ / ↓ на ☰. Новый порядок виден сразу; onReorder сохраняет его
// и возвращает false при ошибке — тогда строки возвращаются на место.

interface Drag {
  id: string;
  from: number;
  to: number;
  startY: number;
  dy: number;
  tops: number[];
  heights: number[];
}

export function SortableList<T extends { id: string }>({
  items,
  onReorder,
  handleLabel,
  renderRow,
}: {
  items: T[];
  onReorder: (ids: string[]) => Promise<boolean>;
  handleLabel: (item: T) => string;
  renderRow: (item: T, handle: ReactNode, index: number) => ReactNode;
}) {
  const [order, setOrder] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());

  const byId = new Map(items.map((i) => [i.id, i]));
  // Пока сохраняется новый порядок — показываем его (строки, которых в нём нет, — в конце).
  const shown = order
    ? [...order.filter((id) => byId.has(id)).map((id) => byId.get(id)!), ...items.filter((i) => !order.includes(i.id))]
    : items;

  async function commit(ids: string[]) {
    if (ids.join() === shown.map((i) => i.id).join()) return;
    setOrder(ids);
    await onReorder(ids);
    setOrder(null);
  }

  function move(ids: string[], from: number, to: number) {
    const next = [...ids];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    return next;
  }

  function start(e: PointerEvent<HTMLButtonElement>, id: string, index: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rects = shown.map((i) => rows.current.get(i.id)?.getBoundingClientRect());
    setDrag({
      id,
      from: index,
      to: index,
      startY: e.clientY,
      dy: 0,
      tops: rects.map((r) => r?.top ?? 0),
      heights: rects.map((r) => r?.height ?? 0),
    });
  }

  function update(e: PointerEvent<HTMLButtonElement>) {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    const center = drag.tops[drag.from] + drag.heights[drag.from] / 2 + dy;
    // Новое место — сколько других строк окажется выше середины перетаскиваемой.
    let to = 0;
    drag.tops.forEach((top, i) => {
      if (i !== drag.from && top + drag.heights[i] / 2 < center) to++;
    });
    setDrag({ ...drag, dy, to });
  }

  function finish() {
    if (!drag) return;
    const { from, to } = drag;
    setDrag(null);
    if (from !== to) commit(move(shown.map((i) => i.id), from, to));
  }

  function keyMove(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : -1;
    if (to < 0 || to >= shown.length) return;
    e.preventDefault();
    commit(move(shown.map((i) => i.id), index, to));
  }

  // Сдвиг строки во время перетаскивания: своя едет за пальцем, соседи уступают место.
  function offset(index: number): number {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    const h = drag.heights[drag.from];
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -h;
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return h;
    return 0;
  }

  return (
    <>
      {shown.map((item, index) => {
        const dragging = drag?.id === item.id;
        const handle = (
          <button
            type="button"
            aria-label={handleLabel(item)}
            title={handleLabel(item)}
            onPointerDown={(e) => start(e, item.id, index)}
            onPointerMove={update}
            onPointerUp={finish}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(e) => keyMove(e, index)}
            className={`flex-none w-[18px] text-[18px] leading-none text-text-tertiary select-none touch-none ${
              dragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            ☰
          </button>
        );
        return (
          <div
            key={item.id}
            ref={(el) => {
              if (el) rows.current.set(item.id, el);
              else rows.current.delete(item.id);
            }}
            style={{ transform: offset(index) ? `translateY(${offset(index)}px)` : undefined }}
            className={`relative bg-surface-card ${
              dragging ? "z-10 shadow-apple" : drag ? "transition-transform duration-150" : ""
            }`}
          >
            {renderRow(item, handle, index)}
          </div>
        );
      })}
    </>
  );
}
