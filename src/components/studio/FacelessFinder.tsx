"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useStudio } from "@/lib/store";
import { compact, getChannel, searchChannels, type ChannelHit, type ChannelStats } from "@/lib/research";
import { newTopicProject, topicIdeas, type TopicIdea } from "@/lib/topic";
import { newAutopilot } from "@/lib/autopilot";
import { uid } from "@/lib/util";
import { Select } from "../ui";
import { useHydrated } from "../Hydrate";

const NICHE_CHIPS = ["History documentary", "Personal finance", "Stories", "Science & space", "Motivation", "True crime", "Animal facts", "Mythology", "Sleep stories", "AI & tech", "African history", "Bible stories"];
type Sort = "subs" | "median" | "monthly" | "pace" | "recent";

/** Faceless Finder: find and track YouTube channels in a niche from public data, and borrow what works. */
export default function FacelessFinder() {
  const hydrated = useHydrated();
  const router = useRouter();
  const st = useStudio();
  const saved = st.finderChannels;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ChannelHit[]>([]);
  const [minSubs, setMinSubs] = useState(10000);
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sort, setSort] = useState<Sort>("subs");
  const [niche, setNiche] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<{ id: string; list: TopicIdea[] } | null>(null);

  const find = async (text = q) => {
    if (!text.trim()) return;
    setQ(text);
    setErr("");
    setBusy("Searching YouTube channels…");
    try {
      const r = await searchChannels(text);
      setHits(r.channels);
      if (!r.channels.length) setErr("No channels came back for that search.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  };

  const track = async (r: string, tag = niche || q) => {
    setErr("");
    setBusy("Reading the channel's public stats…");
    try {
      const c = await getChannel(r);
      const prev = saved.find((x) => x.id === c.id);
      const item: ChannelStats = { ...c, niche: prev?.niche || tag || "", note: prev?.note };
      st.set({ finderChannels: [item, ...saved.filter((x) => x.id !== c.id)] });
      setOpen(c.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  };

  const refreshAll = async () => {
    for (const [i, c] of saved.entries()) {
      setBusy(`Refreshing ${i + 1} of ${saved.length}: ${c.title}…`);
      try {
        const n = await getChannel(c.id);
        st.update("finderChannels", (v) => v.map((x) => (x.id === c.id ? { ...n, niche: x.niche, note: x.note } : x)));
      } catch {
        /* keep the old numbers */
      }
    }
    setBusy("");
  };

  const shown = useMemo(() => {
    const list = saved.filter((c) => !niche || (c.niche || "").toLowerCase() === niche.toLowerCase());
    const key: Record<Sort, (c: ChannelStats) => number> = {
      subs: (c) => c.subscribers || 0,
      median: (c) => c.medianViews,
      monthly: (c) => c.monthlyViewsEstimate,
      pace: (c) => c.uploads30d,
      recent: (c) => (c.lastUpload ? Date.parse(c.lastUpload) : 0),
    };
    return [...list].sort((a, b) => key[sort](b) - key[sort](a));
  }, [saved, niche, sort]);
  const tags = [...new Set(saved.map((c) => c.niche).filter(Boolean))] as string[];

  const ideasFrom = async (c: ChannelStats) => {
    setBusy(`Claude is finding topics in the spirit of ${c.title}…`);
    const list = await topicIdeas(`${c.niche || c.title}. Recent videos from a channel that works (suggest new, original topics in the same spirit, never copies): ${c.recent.slice(0, 12).map((v) => v.title).join("; ")}`, "long");
    setIdeas({ id: c.id, list });
    if (!list.length) setErr("Claude isn't connected: start the bridge and sign Claude Code in.");
    setBusy("");
  };
  const makeVideo = (topic: string) => {
    const p = newTopicProject({ topic });
    st.set({ topicProjects: [p, ...st.topicProjects], activeTopic: p.id });
    router.push("/topic/");
  };
  const toAutopilot = (c: ChannelStats, list: TopicIdea[]) => {
    const items = list.map((i) => ({ id: uid("api"), title: i.title, postAt: 0, status: "queued" as const }));
    const ap = st.autopilots[0];
    if (ap) st.update("autopilots", (v) => v.map((a) => (a.id === ap.id ? { ...a, items: [...a.items, ...items].slice(0, 60) } : a)));
    else st.set({ autopilots: [newAutopilot({ name: c.niche || c.title, niche: c.niche || "", items, paused: true })] });
    setErr(ap ? `Added ${items.length} topics to "${ap.name}". Re-plan its dates in Autopilot.` : `Made a paused Autopilot with ${items.length} topics. Finish its settings in Autopilot.`);
  };

  if (!hydrated) return <div className="p-10 text-w40">Loading…</div>;
  return (
    <div className="max-w-[1200px] mx-auto px-4 py-6 flex flex-col gap-5">
      <div className="text-center flex flex-col items-center gap-2">
        <h1 className="font-display font-bold uppercase text-32">Faceless Finder</h1>
        <p className="text-w60 max-w-[640px]">Find YouTube channels in a niche, track how they're doing from public numbers (subscribers, views on their latest videos, how often they post) and turn what works into your own topics.</p>
      </div>

      <form onSubmit={(e) => (e.preventDefault(), find())} className="flex flex-col sm:flex-row gap-2 max-w-[820px] w-full mx-auto">
        <input aria-label="Search channels" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a niche, e.g. ancient history documentary" className="flex-1 h-11 rounded-12 bg-[#262d32] border border-w10 px-4 text-14 outline-none" />
        <Select label="Minimum subscribers" value={String(minSubs)} onChange={(v) => setMinSubs(Number(v))} options={[["0", "Any size"], ["1000", "1K+ subs"], ["10000", "10K+ subs"], ["100000", "100K+ subs"], ["1000000", "1M+ subs"]].map(([id, label]) => ({ id, label }))} className="text-13 sm:w-32" />
        <button disabled={!!busy} className="h-11 px-5 rounded-12 bg-lime text-dark font-bold disabled:opacity-50">Find channels</button>
      </form>
      <div className="flex flex-wrap justify-center gap-1.5">
        {NICHE_CHIPS.map((n) => (
          <button key={n} onClick={() => find(n)} className="h-8 px-3 rounded-full border border-w10 bg-w5 hover:bg-w10 text-12">{n}</button>
        ))}
      </div>
      <form onSubmit={(e) => (e.preventDefault(), ref.trim() && (track(ref.trim()), setRef("")))} className="flex gap-2 max-w-[820px] w-full mx-auto">
        <input aria-label="Add a channel" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Or add any channel: paste its link or @handle" className="flex-1 h-10 rounded-10 bg-black/20 border border-w10 px-3 text-13 outline-none" />
        <button disabled={!!busy || !ref.trim()} className="h-10 px-4 rounded-10 bg-w10 text-13 font-semibold disabled:opacity-50">Track</button>
      </form>
      {busy && <p className="text-center text-13 text-lime">{busy}</p>}
      {err && <p className="text-center text-13 text-[#ffb347]">{err}</p>}

      {hits.length > 0 && (
        <section className="flex flex-col gap-2">
          <p className="text-13 font-semibold">Results for "{q}" <span className="text-w50 font-normal">· {hits.filter((h) => (h.subscribers ?? 0) >= minSubs).length} of {hits.length} at your size filter</span></p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {hits
              .filter((h) => (h.subscribers ?? 0) >= minSubs)
              .map((h) => (
                <div key={h.id} className="rounded-12 bg-[#262d32] border border-w5 p-3 flex gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {h.avatar ? <img src={h.avatar} alt="" className="w-12 h-12 rounded-full shrink-0" /> : <span className="w-12 h-12 rounded-full bg-w10 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-13 font-semibold truncate">{h.title}</p>
                    <p className="text-12 text-w50">{h.subscribersText || "subscribers hidden"} {h.handle && `· ${h.handle}`}</p>
                    <p className="text-[11px] text-w40 line-clamp-2">{h.description}</p>
                    <div className="flex gap-2 mt-1">
                      <button onClick={() => track(h.id)} className="text-12 text-lime">{saved.some((s) => s.id === h.id) ? "Refresh" : "+ Track"}</button>
                      <a href={`https://www.youtube.com/channel/${h.id}`} target="_blank" rel="noreferrer" className="text-12 text-w50 hover:text-white">Open ↗</a>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      <section className="rounded-16 bg-[#1b2024] border border-w10 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-18 font-bold">Tracked channels ({saved.length})</h2>
          <Select label="Niche" value={niche} onChange={setNiche} options={[{ id: "", label: "All niches" }, ...tags.map((t) => ({ id: t, label: t }))]} className="text-12 w-40" />
          <Select label="Sort" value={sort} onChange={(v) => setSort(v as Sort)} options={[{ id: "subs", label: "Subscribers" }, { id: "median", label: "Median views" }, { id: "monthly", label: "Views, last 30 days (est.)" }, { id: "pace", label: "Uploads, last 30 days" }, { id: "recent", label: "Most recent upload" }]} className="text-12 w-52" />
          {saved.length > 0 && <button disabled={!!busy} onClick={refreshAll} className="ml-auto h-8 px-3 rounded-8 bg-w10 text-12 font-semibold disabled:opacity-50">Refresh all</button>}
        </div>
        {saved.length === 0 && <p className="text-13 text-w50">Search a niche above and track the channels worth watching.</p>}
        {shown.map((c) => (
          <div key={c.id} className="rounded-12 bg-w5 p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.avatar ? <img src={c.avatar} alt="" className="w-10 h-10 rounded-full" /> : <span className="w-10 h-10 rounded-full bg-w10" />}
              <div className="min-w-[180px] flex-1">
                <button onClick={() => setOpen(open === c.id ? null : c.id)} className="text-14 font-semibold text-left hover:text-lime">{c.title}</button>
                <p className="text-[11px] text-w50">
                  {c.handle} {c.lastUpload ? `· last upload ${new Date(c.lastUpload).toLocaleDateString()}` : ""} · checked {new Date(c.checkedAt).toLocaleDateString()}
                </p>
              </div>
              {[
                ["Subscribers", compact(c.subscribers)],
                ["Videos", compact(c.videoCount)],
                ["Median views", compact(c.medianViews)],
                ["Uploads / 30 days", String(c.uploads30d)],
                ["Views / 30 days (est.)", compact(c.monthlyViewsEstimate)],
              ].map(([k, v]) => (
                <div key={k} className="text-center min-w-[78px]">
                  <p className="text-16 font-bold tabular-nums">{v}</p>
                  <p className="text-[10px] text-w50">{k}</p>
                </div>
              ))}
            </div>
            {open === c.id && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2 text-12">
                  <span className="text-w50">Niche tag</span>
                  <input value={c.niche || ""} onChange={(e) => st.update("finderChannels", (v) => v.map((x) => (x.id === c.id ? { ...x, niche: e.target.value } : x)))} className="h-7 w-44 rounded-6 bg-black/20 px-2 outline-none" />
                  <input value={c.note || ""} placeholder="Your notes" onChange={(e) => st.update("finderChannels", (v) => v.map((x) => (x.id === c.id ? { ...x, note: e.target.value } : x)))} className="h-7 flex-1 min-w-[160px] rounded-6 bg-black/20 px-2 outline-none" />
                  <button disabled={!!busy} onClick={() => ideasFrom(c)} className="h-7 px-2.5 rounded-6 bg-[#8db60026] text-lime font-semibold disabled:opacity-50">Topic ideas like this</button>
                  <a href={`https://www.youtube.com/channel/${c.id}`} target="_blank" rel="noreferrer" className="text-w50 hover:text-white">Open ↗</a>
                  <button onClick={() => st.set({ finderChannels: saved.filter((x) => x.id !== c.id) })} className="text-w50 hover:text-white">Remove</button>
                </div>
                {c.description && <p className="text-[11px] text-w50">{c.description}</p>}
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {c.recent.map((v) => (
                    <a key={v.id} href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="rounded-8 bg-black/20 p-2 flex gap-2 hover:bg-black/30">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" className="w-24 aspect-video rounded-4 object-cover shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-12 line-clamp-2">{v.title}</span>
                        <span className="block text-[11px] text-w50">{compact(v.views)} views · {new Date(v.published).toLocaleDateString()}</span>
                      </span>
                    </a>
                  ))}
                </div>
                {ideas?.id === c.id && ideas.list.length > 0 && (
                  <div className="rounded-10 bg-black/20 p-2 flex flex-col gap-1">
                    <div className="flex items-center text-12">
                      <span className="font-semibold">Original topics in this spirit</span>
                      <button onClick={() => toAutopilot(c, ideas.list)} className="ml-auto text-lime">+ Add all to Autopilot</button>
                    </div>
                    {ideas.list.map((i) => (
                      <button key={i.title} onClick={() => makeVideo(i.title)} className="text-left rounded-6 px-2 py-1 hover:bg-w5">
                        <span className="text-12 font-semibold">▶ {i.title}</span> <span className="text-[11px] text-w50">{i.angle}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <p className="text-[11px] text-w40">From public YouTube pages and feeds: subscribers as YouTube shows them, views on each channel's 15 latest videos. "Views / 30 days" is an estimate (median views × videos posted in the last 30 days). Whether a channel is faceless is for you to judge; earnings aren't shown because they can't be known from public data.</p>
      </section>
    </div>
  );
}
