"use client";
import { EMOTIONS, PALETTES, STRENGTHS, type Acting } from "@/lib/presets";

export function PalettePicker({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Colour look">
      {PALETTES.map((p) => {
        const on = value === p.name;
        return (
          <button key={p.name} type="button" aria-pressed={on} title={p.words} onClick={() => onChange(on ? "" : p.name)} className={`h-7 pl-1 pr-2 rounded-full flex items-center gap-1.5 text-[11px] font-semibold ${on ? "bg-white text-dark" : "bg-black/20 hover:bg-w10"}`}>
            <span className="w-5 h-5 rounded-full border border-black/30" style={{ background: `linear-gradient(135deg, ${p.swatch[0]} 50%, ${p.swatch[1]} 50%)` }} />
            {p.name}
          </button>
        );
      })}
    </div>
  );
}

export function ActingPicker({ name, value, onChange }: { name: string; value?: Acting; onChange: (a: Acting | undefined) => void }) {
  return (
    <div className="flex items-center gap-1 text-[11px]">
      <span className="w-16 truncate font-semibold">{name}</span>
      <select aria-label={`${name}'s emotion`} value={value?.emotion || ""} onChange={(e) => onChange(e.target.value ? { emotion: e.target.value, level: value?.level || 2 } : undefined)} className="flex-1 min-w-0 h-6 rounded-[4px] bg-black/30 px-1 outline-none">
        <option value="">Feels…</option>
        {EMOTIONS.map((e) => <option key={e}>{e}</option>)}
      </select>
      <select aria-label={`How strongly ${name} shows it`} disabled={!value?.emotion} value={value?.level || 2} onChange={(e) => value && onChange({ ...value, level: Number(e.target.value) })} className="h-6 rounded-[4px] bg-black/30 outline-none disabled:opacity-40">
        {STRENGTHS.map((s) => <option key={s.level} value={s.level}>{s.name}</option>)}
      </select>
    </div>
  );
}
