"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStudio } from "@/lib/store";
import { NICHES, REGIONS, getDaily, getSuggestions, getTrends, type TrendResult } from "@/lib/research";
import { newTopicProject } from "@/lib/topic";
import { Select } from "../ui";
import { useHydrated } from "../Hydrate";

const COLORS = ["#8db600", "#7cc4ff", "#ffb347", "#ff5c9a", "#b28dff"];
const NICHE_KEY = "fsc-niche-growth";

function Chart({ r }: { r: TrendResult }) {
  const W = 760;
  const H = 220;
  const n = r.points.length;
  const x = (i: number) => 30 + (i / Math.max(1, n - 1)) * (W - 40);
  const y = (v: number) => H - 24 - (v / 100) * (H - 40);
  const ticks = r.points.filter((_, i) => i % Math.max(1, Math.round(n / 6)) === 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Search interest for ${r.keywords.join(", ")}`}>
      {[0, 25, 50, 75, 100].map((v) => (
        <g key={v}>
          <line x1={30} x2={W - 10} y1={y(v)} y2={y(v)} stroke="#ffffff14" />
          <text x={4} y={y(v) + 4} fontSize={10} fill="#ffffff66">{v}</text>
        </g>
      ))}
      {ticks.map((p) => {
        const i = r.points.indexOf(p);
        return (
          <text key={p.t} x={x(i)} y={H - 6} fontSize={10} fill="#ffffff66" textAnchor="middle">
            {new Date(p.t).toLocaleDateString(undefined, { month: "short", year: n > 60 ? "2-digit" : undefined })}
          </text>
        );
      })}
      {r.keywords.map((k, s) => (
        <polyline key={k} fill="none" stroke={COLORS[s]} strokeWidth={2.2} strokeLinejoin="round" points={r.points.map((p, i) => `${x(i)},${y(p.v[s] ?? 0)}`).join(" ")} />
      ))}
    </svg>
  );
}

/** Trend Finder: is a YouTube niche growing? Google Trends' YouTube search data, suggestions and rising searches. */
export default function TrendFinder() {
  const hydrated = useHydrated();
  const router = useRouter();
  const st = useStudio();
  const [q, setQ] = useState("");
  const [geo, setGeo] = useState("");
  const [time, setTime] = useState("12m");
  const [r, setR] = useState<TrendResult | null>(null);
  const [sugg, setSugg] = useState<string[]>([]);
  const [daily, setDaily] = useState<{ title: string; traffic?: string }[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [niches, setNiches] = useState<{ keyword: string; growth: number | null; at: number }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(NICHE_KEY) || "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    getDaily(geo || "US").then((d) => setDaily(d.items)).catch(() => setDaily([]));
  }, [geo]);

  const explore = async (text = q) => {
    const kws = text.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
    if (!kws.length) return;
    setQ(kws.join(", "));
    setErr("");
    setBusy("Reading YouTube search interest…");
    try {
      const [t, s] = await Promise.all([getTrends(kws, geo, time), getSuggestions(kws[0], geo)]);
      setR(t);
      setSugg(s.suggestions);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  };

  const checkNiches = async () => {
    setErr("");
    const out: { keyword: string; growth: number | null; at: number }[] = [];
    for (let i = 0; i < NICHES.length; i += 5) {
      setBusy(`Checking niches ${i + 1}–${Math.min(NICHES.length, i + 5)} of ${NICHES.length}…`);
      try {
        const t = await getTrends(NICHES.slice(i, i + 5), geo, "12m");
        t.series.forEach((s) => out.push({ keyword: s.keyword, growth: s.growth, at: Date.now() }));
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
        break;
      }
    }
    const sorted = out.sort((a, b) => (b.growth ?? -999) - (a.growth ?? -999));
    setNiches(sorted);
    try {
      localStorage.setItem(NICHE_KEY, JSON.stringify(sorted));
    } catch {}
    setBusy("");
  };

  const makeVideo = (topic: string) => {
    const p = newTopicProject({ topic });
    st.set({ topicProjects: [p, ...st.topicProjects], activeTopic: p.id });
    router.push("/topic/");
  };

  if (!hydrated) return <div className="p-10 text-w40">Loading…</div>;
  return (
    <div className="max-w-[1100px] mx-auto px-4 py-6 flex flex-col gap-5">
      <div className="text-center flex flex-col items-center gap-2">
        <span className="text-[11px] font-semibold rounded-full border border-w10 px-3 py-1 text-w60">YouTube Trend Finder</span>
        <h1 className="font-display font-bold uppercase text-36 leading-10">
          Is this niche <span className="text-[#ff5c4d]">growing?</span>
        </h1>
        <p className="text-w60 max-w-[560px]">Type a topic and see how YouTube search interest has moved, what people are typing, and which searches are rising. Compare up to five, separated by commas.</p>
      </div>
      <form onSubmit={(e) => (e.preventDefault(), explore())} className="flex flex-col sm:flex-row gap-2 max-w-[760px] w-full mx-auto">
        <input aria-label="Keyword" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. ancient egypt, vikings" className="flex-1 h-12 rounded-12 bg-[#262d32] border border-w10 px-4 text-14 outline-none" />
        <Select label="Region" value={geo} onChange={setGeo} options={REGIONS.map(([id, label]) => ({ id, label }))} className="text-13 sm:w-36" />
        <Select label="Period" value={time} onChange={setTime} options={[{ id: "30d", label: "Past 30 days" }, { id: "3m", label: "Past 3 months" }, { id: "12m", label: "Past 12 months" }, { id: "5y", label: "Past 5 years" }]} className="text-13 sm:w-36" />
        <button disabled={!!busy} className="h-12 px-6 rounded-12 bg-[#ff5c4d] text-white font-bold disabled:opacity-50">Explore</button>
      </form>
      {daily.length > 0 && (
        <div className="flex flex-col items-center gap-2">
          <p className="text-[11px] tracking-wider text-w40">TRENDING SEARCHES TODAY · {REGIONS.find(([id]) => id === (geo || "US"))?.[1] || geo} (Google)</p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {daily.slice(0, 12).map((d) => (
              <button key={d.title} onClick={() => explore(d.title)} title={d.traffic ? `${d.traffic} searches` : ""} className="h-8 px-3 rounded-full border border-w10 bg-w5 hover:bg-w10 text-12">
                {d.title}
              </button>
            ))}
          </div>
        </div>
      )}
      {busy && <p className="text-center text-13 text-lime">{busy}</p>}
      {err && <p className="text-center text-13 text-[#ff5c9a]">{err}</p>}

      {r && (
        <section className="rounded-16 bg-[#262d32] border border-w5 p-4 flex flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            {r.series.map((s, i) => (
              <div key={s.keyword} className="rounded-12 bg-black/20 px-3 py-2 min-w-[180px]">
                <p className="text-12 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS[i] }} /> {s.keyword}
                </p>
                <p className={`text-24 font-bold ${s.growth == null ? "" : s.growth >= 0 ? "text-lime" : "text-[#ff5c9a]"}`}>{s.growth == null ? "—" : `${s.growth > 0 ? "+" : ""}${s.growth}%`}</p>
                <p className="text-[11px] text-w50">recent quarter vs the rest · interest {s.recentAvg}/100</p>
                <button onClick={() => makeVideo(s.keyword)} className="mt-1 text-12 text-lime">Make a video →</button>
              </div>
            ))}
          </div>
          <Chart r={r} />
          <p className="text-[11px] text-w40">Google Trends, YouTube search: 100 is the busiest point for these keywords in this region and period. Growth compares the latest quarter of the period with the time before it.</p>
          <div className="grid md:grid-cols-3 gap-3">
            {(
              [
                ["Rising searches", r.rising],
                ["Top searches", r.top],
                ["People type…", sugg.map((s) => ({ q: s, v: "" }))],
              ] as const
            ).map(([title, list]) => (
              <div key={title} className="rounded-12 bg-black/20 p-3">
                <p className="text-13 font-semibold mb-2">{title}</p>
                {list.length === 0 && <p className="text-12 text-w40">Not enough data.</p>}
                {list.map((x) => (
                  <div key={x.q} className="flex items-center gap-2 text-12 py-1 border-b border-w5 last:border-0">
                    <button onClick={() => explore(x.q)} className="flex-1 text-left truncate hover:text-lime" title="Explore this">{x.q}</button>
                    {x.v && <span className={`tabular-nums ${String(x.v).startsWith("+") || x.v === "Breakout" ? "text-lime" : "text-w50"}`}>{x.v}</span>}
                    <button onClick={() => makeVideo(x.q)} title="Make a video about this" className="text-w50 hover:text-lime">▶</button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-16 bg-[#1b2024] border border-w10 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-18 font-bold">Fastest growing niches</h2>
          <span className="text-12 text-w50">{niches.length ? `checked ${new Date(niches[0].at).toLocaleDateString()}` : `${NICHES.length} faceless-friendly niches`}</span>
          <button disabled={!!busy} onClick={checkNiches} className="ml-auto h-8 px-3 rounded-8 bg-w10 text-12 font-semibold disabled:opacity-50">
            {niches.length ? "Check again" : "Check now (free)"}
          </button>
        </div>
        {niches.length > 0 && (
          <ol className="grid sm:grid-cols-2 gap-x-6">
            {niches.map((n, i) => (
              <li key={n.keyword} className="flex items-center gap-2 text-13 py-1.5 border-b border-w5">
                <span className="w-6 text-w40 tabular-nums">{i + 1}</span>
                <button onClick={() => explore(n.keyword)} className="flex-1 text-left hover:text-lime">{n.keyword}</button>
                <span className={`tabular-nums font-semibold ${n.growth == null ? "text-w40" : n.growth >= 0 ? "text-lime" : "text-[#ff5c9a]"}`}>{n.growth == null ? "—" : `${n.growth > 0 ? "+" : ""}${n.growth}%`}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-[11px] text-w40">Each niche's YouTube search interest, latest quarter of the past year against the rest of it. It shows direction, not how many views you will get.</p>
      </section>
    </div>
  );
}
