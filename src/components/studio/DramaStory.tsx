"use client";
import { useRef, useState } from "react";
import { adaptScript, DRAMA_SHAPES, DRAMA_STYLES, dramaStories, fixScript, planSeason, shapeIdea, writeEpisode, type DramaStory as Story } from "@/lib/drama";
import { checkScript, splitEpisodes } from "@/lib/dramaCheck";
import { readScriptFile, SCRIPT_ACCEPT } from "@/lib/scriptImport";
import { useStudio } from "@/lib/store";
import type { DramaSeason, Episode } from "@/lib/types";
import { Select } from "../ui";

const card = "rounded-16 bg-[#262d32] border border-w5 p-4 flex flex-col gap-3";
const pill = (on: boolean) => `h-8 px-3 rounded-8 text-12 font-semibold ${on ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`;
const go = "self-start h-10 px-5 rounded-10 bg-lime text-dark font-bold disabled:opacity-40";
const field = "rounded-10 bg-black/20 p-3 text-14 outline-none";

const patchById = (id: string, p: Partial<Episode>) => useStudio.getState().update("episodes", (v) => v.map((e) => (e.id === id ? { ...e, ...p, updatedAt: Date.now() } : e)));
export const secondsOf = (e?: Episode) => Math.round((e?.minutes || 1) * 60);
const inSeason = (id: string) => useStudio.getState().episodes.filter((e) => e.season?.id === id).sort((a, b) => (a.no || 0) - (b.no || 0));

/** Writes episode `no` of a season into its own project (made when there is none) and opens it. */
export async function writeSeasonEpisode(o: { from: Episode; season: DramaSeason; no: number; newProject: (p: Partial<Episode>) => Episode; openProject: (id: string) => void; say: (t: string) => void }) {
  const { from, season, no } = o;
  o.say(`Claude is writing episode ${no}…`);
  const before = inSeason(season.id).filter((e) => (e.no || 0) < no && e.script.trim());
  const script = await writeEpisode({ season, no, seconds: secondsOf(from), style: from.style || "cinematic", previous: before.map((e) => e.script), onStage: o.say });
  const title = `${season.title} · ${no}. ${season.plan[no - 1]?.title || `Episode ${no}`}`;
  const own = inSeason(season.id).find((e) => e.no === no);
  const p: Partial<Episode> = { title, script, scenes: [], season, no, logline: season.line };
  if (own) {
    patchById(own.id, p);
    o.openProject(own.id);
  } else o.newProject({ ...p, aspect: from.aspect, style: from.style, minutes: from.minutes });
}

/** Step 1 of Short Drama: the Short Drama Studio script skill as a guided page. */
export default function DramaStory({ ep, busy, setBusy, setMsg, newProject, openProject, breakdown }: { ep?: Episode; busy: string; setBusy: (t: string) => void; setMsg: (t: string) => void; newProject: (p?: Partial<Episode>) => Episode; openProject: (id: string) => void; breakdown: () => void }) {
  const st = useStudio();
  const [path, setPath] = useState<"" | "help" | "idea" | "script">("");
  const [taste, setTaste] = useState("");
  const [world, setWorld] = useState("");
  const [idea, setIdea] = useState("");
  const [stories, setStories] = useState<Story[]>([]);
  const [seen, setSeen] = useState<Story[]>([]);
  const [pick, setPick] = useState(0);
  const [why, setWhy] = useState("");
  const [story, setStory] = useState<Story | null>(null);
  const [count, setCount] = useState(4);
  const [own, setOwn] = useState("");
  const [ownName, setOwnName] = useState("");
  const [fit, setFit] = useState<{ understood: string; changed: string; problem: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  /** one job at a time; a failure always says why and frees the page */
  const run = async (label: string, f: () => Promise<string | void>) => {
    setMsg("");
    setBusy(label);
    try {
      setMsg((await f()) || "");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  };
  /** an empty project is reused, one with work in it is never overwritten */
  const fresh = (p: Partial<Episode>) => {
    const keep = { style: ep?.style, aspect: ep?.aspect || "9:16", minutes: ep?.minutes || 1 };
    if (ep && !ep.script.trim() && !ep.season && !ep.scenes.length) return patchById(ep.id, p);
    newProject({ ...keep, ...p });
  };
  const suggest = () =>
    run("Claude is thinking of five stories…", async () => {
      const r = await dramaStories({ taste, world, avoid: seen });
      setStories(r.stories);
      setSeen((v) => [...v, ...r.stories].slice(-15));
      setPick(r.pick);
      setWhy(r.why);
      setStory(null);
    });
  const plan = () =>
    story &&
    run(`Claude is planning ${count} episodes…`, async () => {
      const season = await planSeason({ story, count, world });
      fresh({ season, no: 1, title: `${season.title} · 1. ${season.plan[0].title}`, logline: season.line });
      setPath("");
      setStory(null);
      setStories([]);
      return "Here is the season. Change anything you like, then write episode 1.";
    });
  const adapt = () =>
    run("Claude is fitting your script to the format. The story stays yours…", async () => {
      const style = ep?.style || "cinematic";
      const r = await adaptScript({ script: own, seconds: secondsOf(ep), style });
      const parts = splitEpisodes(r.script);
      const title = ownName || r.script.split("\n")[0].slice(0, 60) || "My script";
      const season: DramaSeason = { id: `season_${Date.now().toString(36)}`, title, line: r.understood, type: "", goal: "", who: "", plan: [], world: "" };
      // last to first, so the first episode is the one left open
      for (let i = parts.length - 1; i > 0; i--) newProject({ title: `${title} · Episode ${i + 1}`, script: parts[i], season, no: i + 1, style, minutes: ep?.minutes || 1 });
      const first = { title: parts.length > 1 ? `${title} · Episode 1` : title, script: parts[0], season, no: 1, logline: r.understood, original: own };
      if (parts.length > 1) newProject({ ...first, style, minutes: ep?.minutes || 1 });
      else fresh(first);
      setFit(r);
      setPath("");
      return parts.length > 1 ? `Your script makes ${parts.length} episodes. Each one is its own project in the list above.` : "Your script is ready. Read it through, then break it into scenes.";
    });
  const useAsIs = () => {
    fresh({ title: ownName || "My script", script: own });
    setFit(null);
    setPath("");
  };
  const upload = (f: File) =>
    run(`Reading ${f.name}…`, async () => {
      const text = await readScriptFile(f);
      setOwn(text);
      setOwnName(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      return `Loaded ${f.name} (${text.split(/\s+/).length.toLocaleString()} words).`;
    });

  const season = ep?.season;
  const editSeason = (p: Partial<DramaSeason>) => season && st.update("episodes", (v) => v.map((e) => (e.season?.id === season.id ? { ...e, season: { ...e.season, ...p } } : e)));
  const written = (no: number) => st.episodes.find((e) => e.season?.id === season?.id && e.no === no && e.script.trim());
  const next = season ? season.plan.findIndex((_, i) => !written(i + 1)) + 1 : 0;
  const write = (no: number) => ep && season && run("", async () => {
    await writeSeasonEpisode({ from: ep, season, no, newProject, openProject, say: setBusy });
    setFit(null);
    return `Episode ${no} is written and checked. Read it, change anything, then break it into scenes.`;
  });
  const rewrite = (no: number) => {
    if (!ep?.scenes.length || confirm("Write this episode again? Its script, scenes and shots in this project are replaced.")) void write(no);
  };
  const check = ep?.script.trim() ? checkScript(ep.script, secondsOf(ep)) : null;

  // shown first, before any story exists, so it is never hidden
  const shape = (
    <div className="flex flex-wrap items-center gap-1.5 text-12">
        <span className="text-w60">Aspect ratio</span>
        {DRAMA_SHAPES.map((s) => (
          <button key={s.id} title={s.hint} aria-pressed={(ep?.aspect || "9:16") === s.id} onClick={() => (ep ? patchById(ep.id, { aspect: s.id }) : newProject({ aspect: s.id }))} className={pill((ep?.aspect || "9:16") === s.id)}>{s.label}</button>
        ))}
    </div>
  );
  const settings = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-12">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="text-w60">Episode length</span>
        {[[1, "1 minute"], [1.5, "1½ minutes"], [2, "2 minutes"]].map(([m, label]) => (
          <button key={m} onClick={() => (ep ? patchById(ep.id, { minutes: Number(m) }) : newProject({ minutes: Number(m) }))} className={pill((ep?.minutes || 1) === m)}>{label}</button>
        ))}
      </span>
      <label className="flex items-center gap-2">
        <span className="text-w60">Style</span>
        <Select label="Style" value={ep?.style || "cinematic"} onChange={(v) => (ep ? patchById(ep.id, { style: v }) : newProject({ style: v }))} options={DRAMA_STYLES.map((s) => ({ id: s.id, label: `${s.name} · ${s.hint}` }))} className="text-12 w-56 h-8 rounded-8 bg-w5 px-2" />
      </label>
    </div>
  );
  const where = <input aria-label="Where it is set" value={world} onChange={(e) => setWorld(e.target.value)} placeholder="Your world (optional): country, city, job, who it's for, e.g. Accra, market traders" className="h-10 rounded-10 bg-black/20 px-3 text-14 outline-none" />;
  const asking = path || (!ep?.script.trim() && !season ? "ask" : "");

  return (
    <div className="flex flex-col gap-4">
      {asking ? (
        <section className={card}>
          <div className="flex items-center gap-2">
            <h2 className="text-18 font-bold flex-1">Do you already have an idea?</h2>
            {(ep?.script.trim() || season) && <button onClick={() => setPath("")} className="text-12 text-w50 hover:text-white">Back to my episode</button>}
          </div>
          {shape}
          <div className="grid sm:grid-cols-3 gap-2">
            {([["help", "Help me come up with one", "Claude suggests five stories"], ["idea", "I have an idea", "One line is enough"], ["script", "I have a finished script", "Upload it or paste it"]] as const).map(([id, t, d]) => (
              <button key={id} disabled={!!busy} onClick={() => (setPath(id), setStory(null), setStories([]))} className={`rounded-12 p-3 text-left disabled:opacity-60 ${path === id ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>
                <span className="block text-14 font-bold">{t}</span>
                <span className={`block text-12 ${path === id ? "text-dark/70" : "text-w50"}`}>{d}</span>
              </button>
            ))}
          </div>

          {path === "help" && (
            <>
              <input aria-label="Favourites" value={taste} onChange={(e) => setTaste(e.target.value)} placeholder="2 or 3 films, series or short dramas you love (or leave it empty and Claude chooses)" className="h-10 rounded-10 bg-black/20 px-3 text-14 outline-none" />
              {where}
              <button disabled={!!busy} onClick={suggest} className={go}>{stories.length ? "Show me five others" : "Show me five stories (free)"}</button>
              {stories.map((s, i) => (
                <button key={s.title + i} onClick={() => setStory(s)} className={`rounded-12 p-3 text-left ${story === s ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>
                  <span className="flex flex-wrap items-center gap-2 text-14 font-bold">{i + 1}. {s.title}<span className="text-[11px] font-semibold opacity-60">{s.type}</span>{i === pick && <span className="rounded-6 bg-lime text-dark px-1.5 text-[11px]">Recommended</span>}</span>
                  <span className="block text-13 leading-5 opacity-80">{s.line}</span>
                  {i === pick && why && <span className="block mt-1 text-12 opacity-60">{why}</span>}
                </button>
              ))}
            </>
          )}
          {path === "idea" && (
            <>
              <textarea aria-label="Story idea" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="e.g. A market trader in Accra discovers her new boss is the man who ruined her family" className={`${field} h-24 resize-y`} />
              {where}
              <button disabled={!!busy || !idea.trim()} onClick={() => run("Claude is working on your idea…", async () => setStory(await shapeIdea(idea, world)))} className={go}>{story ? "Try again" : "Shape my idea (free)"}</button>
              {story && (
                <div className="rounded-12 bg-w5 p-3">
                  <p className="text-14 font-bold">{story.title}</p>
                  <p className="text-13 leading-5 text-w80">{story.line}</p>
                  {story.why && <p className="mt-1 text-12 text-w50">{story.why}</p>}
                </div>
              )}
            </>
          )}
          {(path === "help" || path === "idea") && story && (
            <div className="flex flex-wrap items-center gap-1.5 text-12">
              <span className="text-w60">How many episodes?</span>
              {[4, 8, 12].map((n) => (
                <button key={n} onClick={() => setCount(n)} className={pill(count === n)}>{n}{n === 4 ? " · best for a first time" : ""}</button>
              ))}
              <button disabled={!!busy} onClick={plan} className={`${go} sm:ml-auto`}>Plan the season (free) →</button>
            </div>
          )}
          {path === "script" && (
            <>
              <button onClick={() => file.current?.click()} className="h-16 rounded-10 border border-dashed border-w20 bg-black/20 grid place-items-center text-13 text-w60 hover:text-white">Upload PDF, Word, Final Draft, Fountain or text (up to 10 MB)</button>
              <input ref={file} type="file" accept={SCRIPT_ACCEPT} hidden onChange={(e) => (e.target.files?.[0] && upload(e.target.files[0]), (e.target.value = ""))} />
              <textarea aria-label="Your script" value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Or paste it here" className={`${field} h-40 font-mono text-12 resize-y`} />
              {settings}
              <div className="flex flex-wrap items-center gap-2">
                <button disabled={!!busy || !own.trim()} onClick={adapt} className={go}>Fit it to the format (free)</button>
                <button disabled={!!busy || !own.trim()} onClick={useAsIs} className="h-10 px-4 rounded-10 bg-w10 text-13 font-semibold disabled:opacity-40">Use it exactly as it is</button>
              </div>
              <p className="text-12 text-w50">Fitting keeps your story and who says what. It adds ages and looks, turns feelings into actions and trims it to length.</p>
            </>
          )}
        </section>
      ) : (
        <button disabled={!!busy} onClick={() => setPath("help")} className="self-start h-9 px-4 rounded-10 bg-w5 hover:bg-w10 text-13 font-semibold disabled:opacity-50">+ Start another story</button>
      )}

      {!path && ep && season && season.plan.length > 0 && (
        <section className={card}>
          <input aria-label="Series title" value={season.title} onChange={(e) => editSeason({ title: e.target.value })} className="bg-transparent outline-none font-display font-bold text-20" />
          <p className="text-13 text-w60">{season.line}</p>
          {([["goal", "The goal"], ["who", "Who is who"]] as const).map(([k, label]) => (
            <label key={k} className="flex flex-col gap-1 text-12">
              <span className="text-w50">{label}</span>
              <textarea value={season[k]} onChange={(e) => editSeason({ [k]: e.target.value })} rows={3} className="rounded-8 bg-black/20 p-2 text-13 outline-none resize-y" />
            </label>
          ))}
          {shape}
          {settings}
          <ol className="flex flex-col gap-2">
            {season.plan.map((p, i) => {
              const no = i + 1;
              const done = written(no);
              const edit = (x: Partial<typeof p>) => editSeason({ plan: season.plan.map((q, k) => (k === i ? { ...q, ...x } : q)) });
              return (
                <li key={i} className={`rounded-12 bg-w5 p-3 flex flex-col gap-2 ${ep.no === no ? "outline outline-1 outline-lime/50" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`w-6 h-6 rounded-full grid place-items-center text-12 font-bold ${done ? "bg-lime text-dark" : "bg-w10"}`}>{done ? "✓" : no}</span>
                    <input aria-label={`Episode ${no} title`} value={p.title} onChange={(e) => edit({ title: e.target.value })} className="flex-1 min-w-[140px] bg-transparent outline-none text-14 font-bold" />
                    {done && done.id !== ep.id && <button disabled={!!busy} onClick={() => openProject(done.id)} className={pill(false)}>Open</button>}
                    {done && done.id === ep.id && <button disabled={!!busy} onClick={() => rewrite(no)} className={pill(false)}>Write it again</button>}
                    {no === next && <button disabled={!!busy} onClick={() => write(no)} className="h-8 px-3 rounded-8 bg-lime text-dark text-12 font-bold disabled:opacity-40">Write episode {no} (free)</button>}
                  </div>
                  <textarea aria-label={`Episode ${no} story`} value={p.story} onChange={(e) => edit({ story: e.target.value })} rows={5} className="rounded-8 bg-black/20 p-2 text-13 leading-5 text-w80 outline-none resize-y" />
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {!path && ep && (ep.script.trim() || !season) && (
        <section className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Episode title" value={ep.title} onChange={(e) => patchById(ep.id, { title: e.target.value })} className="flex-1 min-w-[200px] bg-transparent outline-none font-display font-bold text-20" />
            {check && <span className="text-12 text-w50">{check.words} spoken words · {check.lines} lines · {check.speakers.length} speakers · about {check.seconds} s of {check.target}</span>}
          </div>
          {fit && ep.original && (
            <div className="rounded-10 bg-w5 p-3 text-13 flex flex-col gap-1">
              {fit.understood && <p><b>How I understood it:</b> {fit.understood}</p>}
              {fit.changed && <p><b>What changed:</b> {fit.changed}</p>}
              {fit.problem && <p className="text-[#ffb347]"><b>Worth a look:</b> {fit.problem}</p>}
            </div>
          )}
          <textarea aria-label="Script" value={ep.script} onChange={(e) => patchById(ep.id, { script: e.target.value })} placeholder={"SCENE 1. A MARKET STALL. DAY.\n\nAma sets out her kente cloth.\n\nAMA: Not today. Not him."} className="h-80 rounded-10 bg-black/20 p-3 font-mono text-12 leading-5 outline-none resize-y" />
          {check && check.findings.length > 0 && (
            <details className="text-12 text-w60">
              <summary className="cursor-pointer">{check.findings.length} thing{check.findings.length > 1 ? "s" : ""} could come out better on video</summary>
              <ul className="mt-1 list-disc pl-5">{check.findings.slice(0, 12).map((f) => <li key={f.text} className={f.level === "error" ? "text-[#ffb347]" : ""}>{f.text}</li>)}</ul>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={!!busy || !ep.script.trim()} onClick={breakdown} className="h-11 px-6 rounded-12 bg-lime text-dark font-bold disabled:opacity-40">Break into scenes & shots (free) →</button>
            {check && check.findings.length > 0 && (
              <button
                disabled={!!busy}
                onClick={() =>
                  run("Claude is fixing what the check found…", async () => {
                    const r = await fixScript(ep.script, secondsOf(ep), setBusy);
                    if (r === ep.script) return "Claude couldn't improve it without changing the story, so it was left as it is.";
                    patchById(ep.id, { script: r });
                    return "Fixed. The story is the same.";
                  })
                }
                className="h-11 px-4 rounded-12 bg-w10 text-13 font-semibold disabled:opacity-40"
              >
                Let Claude fix these
              </button>
            )}
            {ep.original && ep.original !== ep.script && <button disabled={!!busy} onClick={() => confirm("Put your original script back? The fitted version is replaced.") && patchById(ep.id, { script: ep.original })} className="h-11 px-4 rounded-12 bg-w5 text-13 font-semibold">Use my original</button>}
          </div>
        </section>
      )}
    </div>
  );
}
