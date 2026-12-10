"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useStudio } from "@/lib/store";
import { PROMPT_TOOLS, buildPrompt } from "@/lib/topic";
import { useHydrated } from "../Hydrate";

interface Saved {
  id: string;
  tool: string;
  task: string;
  brief: string;
  prompt: string;
  at: number;
}
const KEY = "fsc-prompt-history";
const loadSaved = (): Saved[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
};

/** Prompt Builder: pick a tool and a task, describe the idea, Claude writes a prompt that tool responds to. */
export default function PromptBuilder() {
  const hydrated = useHydrated();
  const router = useRouter();
  const set = useStudio((s) => s.set);
  const [toolId, setToolId] = useState(PROMPT_TOOLS[0].id);
  const tool = PROMPT_TOOLS.find((t) => t.id === toolId)!;
  const [task, setTask] = useState(tool.tasks[0]);
  const [brief, setBrief] = useState("");
  const [extras, setExtras] = useState("");
  const [out, setOut] = useState<{ prompt: string; notes: string; mode: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved[]>(() => (typeof window === "undefined" ? [] : loadSaved()));
  const [msg, setMsg] = useState("");

  const run = async () => {
    if (!brief.trim()) return setMsg("Describe your idea first.");
    setBusy(true);
    setMsg("");
    const r = await buildPrompt(toolId, task, brief, extras).catch((e: Error) => (setMsg(e.message), null));
    if (!r) return setBusy(false);
    setOut(r);
    const item: Saved = { id: String(Date.now()), tool: tool.name, task, brief, prompt: r.prompt, at: Date.now() };
    const next = [item, ...saved].slice(0, 30);
    setSaved(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
    setBusy(false);
  };
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => setMsg("Copied."));
  const sendTo = (where: "image" | "video") => {
    if (!out) return;
    set({ prompt: out.prompt });
    router.push(where === "image" ? "/ai/image/" : "/ai/video/");
  };

  if (!hydrated) return <div className="p-10 text-w40">Loading…</div>;
  return (
    <div className="max-w-[1100px] mx-auto px-4 py-6 flex flex-col gap-5">
      <div>
        <h1 className="font-display font-bold uppercase text-32">Prompt Builder</h1>
        <p className="text-w60">Pick the tool you'll use and what you want to make. Claude writes a ready-to-paste prompt in the way that tool responds to best.</p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {PROMPT_TOOLS.map((t) => (
          <button key={t.id} onClick={() => (setToolId(t.id), setTask(t.tasks[0]))} className={`text-left rounded-12 p-3 border ${toolId === t.id ? "bg-white text-dark border-white" : "bg-w5 border-w10 hover:bg-w10"}`}>
            <span className="block text-14 font-bold">{t.name}</span>
            <span className={`block text-12 ${toolId === t.id ? "text-dark/60" : "text-w50"}`}>{t.hint}</span>
          </button>
        ))}
      </div>
      <div className="rounded-16 bg-[#262d32] border border-w5 p-4 flex flex-col gap-3">
        <p className="text-14 font-semibold">What do you want to do in {tool.name}?</p>
        <div className="flex flex-wrap gap-1.5">
          {tool.tasks.map((t) => (
            <button key={t} onClick={() => setTask(t)} className={`h-8 px-3 rounded-8 text-12 font-semibold ${task === t ? "bg-lime text-dark" : "bg-w5 hover:bg-w10"}`}>
              {t}
            </button>
          ))}
        </div>
        <textarea aria-label="Your idea" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Your idea in plain words, e.g. a market woman in Accra at dawn selling kente, warm and hopeful" className="h-24 rounded-10 bg-black/20 p-3 text-14 outline-none resize-y" />
        <input aria-label="Details" value={extras} onChange={(e) => setExtras(e.target.value)} placeholder="Optional details: aspect ratio, length, mood, character names, things to avoid…" className="h-10 rounded-10 bg-black/20 px-3 text-13 outline-none" />
        <div className="flex items-center gap-2">
          <button disabled={busy} onClick={run} className="h-10 px-5 rounded-10 bg-lime text-dark font-bold disabled:opacity-50">
            {busy ? "Claude is writing…" : "Build prompt (free)"}
          </button>
          {msg && <span className="text-12 text-w60">{msg}</span>}
        </div>
      </div>
      {out && (
        <div className="rounded-16 bg-[#1b2024] border border-w10 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <p className="text-14 font-semibold">Your prompt</p>
            {out.mode !== "live" && <span className="text-[11px] text-[#ff5c9a]">template (Claude not connected)</span>}
            <div className="ml-auto flex gap-1.5">
              <button onClick={() => copy(out.prompt)} className="h-8 px-3 rounded-8 bg-white text-dark text-12 font-semibold">Copy</button>
              <button onClick={() => sendTo("image")} className="h-8 px-3 rounded-8 bg-w10 text-12 font-semibold">Use in Image studio</button>
              <button onClick={() => sendTo("video")} className="h-8 px-3 rounded-8 bg-w10 text-12 font-semibold">Use in Video studio</button>
            </div>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-13 leading-6 bg-black/20 rounded-10 p-3">{out.prompt}</pre>
          {out.notes && <p className="text-12 text-w60">Tip: {out.notes}</p>}
        </div>
      )}
      {saved.length > 0 && (
        <details className="rounded-16 bg-w5 p-3">
          <summary className="cursor-pointer text-13 font-semibold">Recent prompts ({saved.length})</summary>
          <div className="mt-2 flex flex-col gap-2">
            {saved.map((s) => (
              <div key={s.id} className="rounded-10 bg-black/20 p-2 text-12">
                <div className="flex items-center gap-2 text-w50">
                  <span>{s.tool} · {s.task}</span>
                  <button onClick={() => copy(s.prompt)} className="ml-auto text-lime">Copy</button>
                  <button onClick={() => setOut({ prompt: s.prompt, notes: "", mode: "live" })} className="text-lime">Open</button>
                </div>
                <p className="line-clamp-2 mt-1">{s.prompt}</p>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
