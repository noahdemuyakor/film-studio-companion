"use client";
import { useRef, useState } from "react";
import { useStudio } from "@/lib/store";

export type Mention = { kind: string; id: string; name: string };

/** Everyone and everything that can be tagged: cast first, then saved places, props and styles. */
export function useTaggable(): Mention[] {
  const cast = useStudio((s) => s.cast);
  const vault = useStudio((s) => s.vault);
  const faces = new Set(cast.map((c) => c.faceRefId));
  return [
    ...cast.map((c) => ({ kind: "cast", id: c.id, name: c.name })),
    ...vault.filter((v) => !faces.has(v.id) && v.kind !== "audio").map((v) => ({ kind: v.kind as string, id: v.id, name: v.name })),
  ];
}

/** A prompt box where typing @ offers the cast and the Vault. */
export default function MentionBox({ value, onValue, onPick, wrap = "", ...rest }: { value: string; onValue: (v: string) => void; onPick?: (m: Mention) => void; wrap?: string } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
  const all = useTaggable();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [q, setQ] = useState<{ from: number; to: number; text: string } | null>(null);
  const [at, setAt] = useState(0);
  const list = q ? all.filter((m) => m.name.toLowerCase().includes(q.text.toLowerCase())).slice(0, 6) : [];
  const look = (el: HTMLTextAreaElement) => {
    const to = el.selectionStart ?? el.value.length;
    const m = el.value.slice(0, to).match(/(^|\s)@([^@\n]{0,24})$/);
    setQ(m ? { from: to - m[2].length - 1, to, text: m[2] } : null);
    setAt(0);
  };
  const pick = (m: Mention) => {
    if (!q) return;
    const next = `${value.slice(0, q.from)}${m.name} ${value.slice(q.to)}`;
    onValue(next);
    onPick?.(m);
    setQ(null);
    requestAnimationFrame(() => {
      const p = q.from + m.name.length + 1;
      ref.current?.focus();
      ref.current?.setSelectionRange(p, p);
    });
  };
  return (
    <div className={`relative ${wrap}`}>
      <textarea
        {...rest}
        ref={ref}
        value={value}
        onChange={(e) => (onValue(e.target.value), look(e.target))}
        onBlur={(e) => (setQ(null), rest.onBlur?.(e))}
        onKeyDown={(e) => {
          if (list.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              return setAt((at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              return pick(list[at] || list[0]);
            }
            if (e.key === "Escape") return setQ(null);
          }
          rest.onKeyDown?.(e);
        }}
      />
      {list.length > 0 && (
        <ul role="listbox" aria-label="Tag a character, place or prop" className="nodrag nowheel absolute left-0 bottom-full mb-1 z-50 w-56 rounded-10 bg-[#1b2024] border border-w10 p-1 shadow-2xl">
          {list.map((m, i) => (
            <li key={m.id} role="option" aria-selected={i === at}>
              <button type="button" onMouseDown={(e) => (e.preventDefault(), pick(m))} className={`w-full flex items-center gap-2 rounded-6 px-2 h-8 text-12 text-left ${i === at ? "bg-w10" : "hover:bg-w5"}`}>
                <span className="font-semibold truncate">{m.name}</span>
                <span className="ml-auto text-w40 capitalize">{m.kind === "cast" ? "character" : m.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
