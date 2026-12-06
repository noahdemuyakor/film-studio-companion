"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useStudio } from "@/lib/store";
import { callClaude, claudeSource } from "@/lib/engine";
import { newTopicProject } from "@/lib/topic";
import { uid } from "@/lib/util";
import { useHydrated } from "../Hydrate";

const STARTERS = [
  ["Faceless YouTube", "Help me pick a faceless YouTube niche I can make consistently with AI, and plan my first 10 videos."],
  ["Short drama", "I want to make a vertical short drama series. Help me shape the premise, characters and episode 1 hook."],
  ["Grow my channel", "Review my channel plan: what should I post, how often, and how do I write titles and thumbnails that get clicks honestly?"],
  ["Script doctor", "I'll paste a script. Tighten the hook, cut filler and make every line earn its place."],
  ["Which model?", "Which image and video models in my studio should I use for a cinematic African history documentary, and at what resolution to keep costs sensible?"],
];

const SYSTEM = [
  "You are AI Coach inside Film Studio Companion, an AI film and faceless-video studio. The person makes videos with Claude and renders on Flick, OpenArt, ImagineArt, Google Flow, Pixmax and PixVerse, paying from whichever platform they choose.",
  "Coach them on niches, video ideas, scripts, hooks, titles, thumbnails, posting rhythm, short dramas and cinematic craft, and on which studio tool to use (Topic to Video, Autopilot, Cinema Studio, Image, Canvas, Short Drama, Prompt Builder, Timeline).",
  "Be practical, specific and encouraging. Never invent view counts, earnings or statistics; say when something is an estimate or a guess. Keep answers tight: short paragraphs and bullet lists.",
  'When you suggest video topics, put each on its own line starting with "- " so they can be turned into videos with one click.',
].join(" ");

export default function CoachStudio() {
  const hydrated = useHydrated();
  const router = useRouter();
  const st = useStudio();
  const chat = st.coachChat;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat.length, busy]);

  const send = async (q: string) => {
    if (!q.trim() || busy) return;
    const next = [...chat, { role: "user" as const, text: q.trim(), at: Date.now() }];
    st.set({ coachChat: next });
    setText("");
    setBusy(true);
    const history = next.slice(-12).map((m) => `${m.role === "user" ? "Me" : "Coach"}: ${m.text}`).join("\n\n");
    const reply = await callClaude(SYSTEM, `${history}\n\nCoach:`, 2200);
    st.set({ coachChat: [...next, { role: "assistant", text: reply?.trim() || "I couldn't reach Claude. Start the local bridge (start-bridge.ps1) and try again.", at: Date.now() }] });
    setBusy(false);
  };

  const topicsIn = (t: string) => t.split("\n").map((l) => l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.{6,140})$/)?.[1]?.replace(/\*\*/g, "").trim()).filter(Boolean) as string[];
  const makeVideo = (topic: string) => {
    const p = newTopicProject({ topic });
    st.set({ topicProjects: [p, ...st.topicProjects], activeTopic: p.id });
    router.push("/topic/");
  };
  const toAutopilot = (topics: string[]) => {
    const ap = st.autopilots[0];
    if (!ap) {
      navigator.clipboard?.writeText(topics.join("\n"));
      return setMsg("No Autopilot yet: topics copied. Paste them under Autopilot → Write my own.");
    }
    st.update("autopilots", (v) => v.map((a) => (a.id === ap.id ? { ...a, items: [...a.items, ...topics.map((title) => ({ id: uid("api"), title, postAt: 0, status: "queued" as const }))].slice(0, 60) } : a)));
    setMsg(`Added ${topics.length} topics to "${ap.name}". Open Autopilot → Re-plan dates to schedule them.`);
  };

  if (!hydrated) return <div className="p-10 text-w40">Loading…</div>;
  return (
    <div className="max-w-[860px] mx-auto px-4 flex flex-col h-[calc(100vh-84px)]">
      <div className="flex-1 overflow-y-auto thin-scroll py-6 flex flex-col gap-4">
        {chat.length === 0 ? (
          <div className="m-auto text-center flex flex-col items-center gap-4">
            <h1 className="font-display font-bold text-32">What do you want to work on?</h1>
            <p className="text-w60 max-w-[520px]">Your AI Coach for channels, scripts, short dramas and cinematic craft. Ask anything; turn its topic ideas into videos with one click.</p>
            <div className="flex flex-wrap justify-center gap-2">
              {STARTERS.map(([k, q]) => (
                <button key={k} onClick={() => send(q)} className="h-9 px-4 rounded-full border border-w10 bg-w5 hover:bg-w10 text-13">
                  {k}
                </button>
              ))}
            </div>
            {claudeSource() === "none" && <p className="text-12 text-[#ff5c9a]">Claude isn't connected. Start the local bridge and save its token in Settings.</p>}
          </div>
        ) : (
          chat.map((m, i) => {
            const topics = m.role === "assistant" ? topicsIn(m.text) : [];
            return (
              <div key={i} className={m.role === "user" ? "self-end max-w-[80%] rounded-16 bg-white text-dark px-4 py-2.5 text-14" : "self-start max-w-[92%] flex flex-col gap-2"}>
                <p className={`whitespace-pre-wrap leading-6 ${m.role === "assistant" ? "text-14" : ""}`}>{m.text}</p>
                {topics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {topics.slice(0, 6).map((t) => (
                      <button key={t} onClick={() => makeVideo(t)} title="Open in Topic to Video" className="h-7 px-2.5 rounded-full bg-[#8db60026] text-lime text-12 font-semibold max-w-[300px] truncate">
                        ▶ {t}
                      </button>
                    ))}
                    <button onClick={() => toAutopilot(topics)} className="h-7 px-2.5 rounded-full bg-w10 text-12 font-semibold">
                      + Add all {topics.length} to Autopilot
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
        {busy && <p className="self-start text-13 text-w50 animate-pulse">Coach is thinking…</p>}
        <div ref={end} />
      </div>
      {msg && <p className="text-12 text-w60 pb-1">{msg}</p>}
      <form onSubmit={(e) => (e.preventDefault(), send(text))} className="mb-4 rounded-16 bg-[#262d32] border border-w10 p-2 flex gap-2 items-end">
        <textarea aria-label="Ask the coach" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send(text))} placeholder="Ask me anything…" className="flex-1 h-12 max-h-40 bg-transparent resize-y outline-none text-14 px-2 pt-2" />
        {chat.length > 0 && (
          <button type="button" onClick={() => st.set({ coachChat: [] })} className="h-9 px-3 rounded-10 bg-w5 text-12">
            New chat
          </button>
        )}
        <button type="submit" disabled={busy || !text.trim()} className="h-9 px-4 rounded-10 bg-lime text-dark text-13 font-bold disabled:opacity-40">
          Send
        </button>
      </form>
      <p className="text-center text-[11px] text-w40 pb-2">Coach runs on your Claude sign-in. It can be wrong, so check important facts.</p>
    </div>
  );
}
