"use client";
import NextLink from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useStudio } from "@/lib/store";
import { DAY_NAMES, newAutopilot, perVideoCost, reschedule, slots, type Autopilot, type ApItem } from "@/lib/autopilot";
import { audioPlatforms, listVoices, type Voice } from "@/lib/audio";
import { CAPTIONS, FORMATS, STYLES, sceneCount, topicIdeas } from "@/lib/topic";
import { uid } from "@/lib/util";
import { Select } from "../ui";
import { LiveToggle, PayWith } from "./shared";
import { useHydrated } from "../Hydrate";

const STEPS = ["Topics", "Schedule", "Video", "Turn on"] as const;
const pill = (on: boolean) => `h-8 px-3 rounded-8 text-12 font-semibold ${on ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`;
const fmtDate = (t: number) => new Date(t).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const STATUS_TONE: Record<ApItem["status"], string> = { queued: "text-w50", making: "text-lime", ready: "text-[#7cc4ff]", posted: "text-w40", skipped: "text-w40", failed: "text-[#ff5c9a]" };

export default function AutopilotStudio() {
  const hydrated = useHydrated();
  const st = useStudio();
  const [tab, setTab] = useState<"new" | "mine">("new");
  const [step, setStep] = useState(0);
  const [ap, setAp] = useState<Autopilot>(() => newAutopilot());
  const t = ap.template;
  const setT = (x: Partial<Autopilot["template"]>) => setAp((a) => ({ ...a, template: { ...a.template, ...x } }));
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (hydrated && st.autopilots.length && tab === "new" && !ap.items.length) setTab("mine");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  /* topics */
  const [count, setCount] = useState(10);
  const [source, setSource] = useState<"ai" | "channel" | "own">("ai");
  const [channelTitles, setChannelTitles] = useState("");
  const [own, setOwn] = useState("");
  const addTitles = (titles: string[]) => setAp((a) => ({ ...a, items: [...a.items, ...titles.filter(Boolean).map((title) => ({ id: uid("api"), title: title.trim(), postAt: 0, status: "queued" as const }))].slice(0, 30) }));
  const findIdeas = async () => {
    setBusy("Claude is finding topics…");
    const niche = source === "channel" ? `${ap.niche}. Videos from a channel I like (suggest new topics in the same spirit, never copies): ${channelTitles}` : ap.niche;
    const got = await topicIdeas(niche, (t.format as "long") || "long");
    const more = got.length < count ? await topicIdeas(`${niche}. Different ideas from: ${got.map((g) => g.title).join("; ")}`, (t.format as "long") || "long") : [];
    addTitles([...got, ...more].slice(0, count).map((g) => g.title));
    if (!got.length) setMsg("Claude isn't connected: start the local bridge, or write your own topics.");
    setBusy("");
  };

  /* schedule preview */
  const planned = useMemo(() => reschedule(ap), [ap]);
  const calendarMonth = useMemo(() => {
    const first = planned.items[0]?.postAt ? new Date(planned.items[0].postAt) : new Date();
    return { y: first.getFullYear(), m: first.getMonth() };
  }, [planned]);

  /* voices */
  const aPfs = audioPlatforms(st.platforms);
  const vpf = aPfs.find((x) => x.id === t.voicePf) || aPfs[0];
  const [voices, setVoices] = useState<Voice[]>([]);
  useEffect(() => {
    if (!vpf) return;
    listVoices(vpf, { language: t.language || "en" })
      .then((v) => {
        setVoices(v);
        if (!t.voiceId || t.voicePf !== vpf.id) setT({ voicePf: vpf.id, voiceId: v[0]?.id, voiceName: v[0]?.name, voice2Id: v[1]?.id, voice2Name: v[1]?.name });
      })
      .catch(() => setVoices([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vpf?.id, t.language]);

  const imageModels = st.models.filter((m) => m.kind === "image" && m.enabled);
  const videoModels = st.models.filter((m) => m.kind === "video" && m.enabled);
  const per = perVideoCost(ap);
  const [agree, setAgree] = useState({ review: false, rights: false });

  const turnOn = () => {
    const saved = reschedule({ ...ap, template: { ...ap.template, imageModelId: ap.template.imageModelId || st.imageModelId } });
    st.set({ autopilots: [saved, ...st.autopilots.filter((a) => a.id !== saved.id)] });
    setTab("mine");
    setMsg(`"${saved.name}" is on. ${st.liveRenders ? "" : "Switch Live on so it can render."}`);
    setAp(newAutopilot());
    setStep(0);
  };

  if (!hydrated) return <div className="p-10 text-w40">Loading…</div>;

  const mine = (
    <div className="flex flex-col gap-4">
      {!st.autopilots.length && <p className="text-w50">No Autopilots yet. Set one up in New Autopilot.</p>}
      {st.autopilots.map((a) => (
        <MyAutopilot key={a.id} ap={a} />
      ))}
    </div>
  );

  const wizard = (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_300px] gap-4">
      <div className="rounded-16 bg-[#262d32] border border-w5 p-4 flex flex-col gap-4">
        <ol className="flex items-center gap-2 text-12">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              <button onClick={() => setStep(i)} className={`w-6 h-6 rounded-full grid place-items-center font-bold ${i <= step ? "bg-lime text-dark" : "bg-w10"}`}>
                {i < step ? "✓" : i + 1}
              </button>
              <span className={i === step ? "font-semibold" : "text-w50"}>{s}</span>
              {i < STEPS.length - 1 && <span className="w-6 h-px bg-w10" />}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-20 font-bold">What should the videos be about?</h2>
            <p className="text-13 text-w60">Build a list of up to 30 topics. One topic becomes one video.</p>
            <div className="grid sm:grid-cols-3 gap-2">
              {(
                [
                  ["ai", "Let Claude find topics", "Ideas for your niche that people look for"],
                  ["channel", "Ideas from a channel", "Paste titles from a channel you like: Claude suggests new ones in that spirit"],
                  ["own", "Write my own", "One topic per line"],
                ] as const
              ).map(([id, name, hint]) => (
                <button key={id} onClick={() => setSource(id)} className={`text-left rounded-12 p-3 ${source === id ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>
                  <span className="block text-13 font-bold">{name}</span>
                  <span className={`block text-12 ${source === id ? "text-dark/60" : "text-w50"}`}>{hint}</span>
                </button>
              ))}
            </div>
            {source !== "own" ? (
              <div className="flex flex-col gap-2">
                <input value={ap.niche} onChange={(e) => setAp({ ...ap, niche: e.target.value })} placeholder="Your niche, e.g. personal finance for beginners" className="h-10 rounded-10 bg-black/20 px-3 text-13 outline-none" />
                {source === "channel" && <textarea value={channelTitles} onChange={(e) => setChannelTitles(e.target.value)} placeholder="Paste a few video titles from the channel, one per line" className="h-24 rounded-10 bg-black/20 p-3 text-13 outline-none resize-y" />}
                <label className="flex items-center gap-2 text-12">
                  <span className="text-w60">How many</span>
                  <input type="range" min={1} max={30} value={count} onChange={(e) => setCount(Number(e.target.value))} className="flex-1 accent-[#8db600]" />
                  <span className="w-8 text-right">{count}</span>
                </label>
                <button disabled={!!busy || (!ap.niche.trim() && !channelTitles.trim())} onClick={findIdeas} className="self-start h-9 px-4 rounded-10 bg-lime text-dark text-13 font-bold disabled:opacity-50">
                  Find new ideas (free)
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <textarea value={own} onChange={(e) => setOwn(e.target.value)} placeholder={"How to start building wealth with $0\nWhy compound interest feels slow, then fast"} className="h-32 rounded-10 bg-black/20 p-3 text-13 outline-none resize-y" />
                <button onClick={() => (addTitles(own.split("\n")), setOwn(""))} className="self-start h-9 px-4 rounded-10 bg-lime text-dark text-13 font-bold">
                  Add to list
                </button>
              </div>
            )}
            <div className="rounded-12 bg-black/20 p-2 flex flex-col gap-1">
              <div className="flex items-center text-12 text-w50 px-1">
                Your topics · {ap.items.length} of 30
                <button onClick={() => setAp({ ...ap, items: [...ap.items, { id: uid("api"), title: "", postAt: 0, status: "queued" }] })} className="ml-auto text-lime">
                  + Add one
                </button>
                <button onClick={() => setAp({ ...ap, items: [] })} className="ml-3 text-w50 hover:text-white">
                  Clear all
                </button>
              </div>
              {ap.items.map((it, i) => (
                <div key={it.id} className="flex items-center gap-1.5">
                  <span className="w-6 text-right text-[11px] text-w40">{i + 1}</span>
                  <input value={it.title} onChange={(e) => setAp({ ...ap, items: ap.items.map((x) => (x.id === it.id ? { ...x, title: e.target.value } : x)) })} className="flex-1 h-8 rounded-6 bg-w5 px-2 text-12 outline-none" />
                  <button aria-label="Move up" onClick={() => i > 0 && setAp({ ...ap, items: ap.items.map((x, k) => (k === i - 1 ? ap.items[i] : k === i ? ap.items[i - 1] : x)) })} className="w-7 h-7 rounded-6 bg-w5 text-12">↑</button>
                  <button aria-label="Remove" onClick={() => setAp({ ...ap, items: ap.items.filter((x) => x.id !== it.id) })} className="w-7 h-7 rounded-6 bg-w5 text-12">✕</button>
                </div>
              ))}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-20 font-bold">How often should a video be ready?</h2>
            <p className="text-13 text-w60">Each video is made about {ap.makeAheadHours} hours before its slot, so you have time to check it before you post.</p>
            <div className="flex flex-wrap gap-1.5">
              <button onClick={() => setAp({ ...ap, schedule: { ...ap.schedule, days: [0, 1, 2, 3, 4, 5, 6] } })} className={pill(ap.schedule.days.length === 7)}>Every day</button>
              <button onClick={() => setAp({ ...ap, schedule: { ...ap.schedule, days: [1, 3, 5] } })} className={pill(ap.schedule.days.join() === "1,3,5")}>Mon · Wed · Fri</button>
              {DAY_NAMES.map((d, i) => (
                <button key={d} onClick={() => setAp({ ...ap, schedule: { ...ap.schedule, days: ap.schedule.days.includes(i) ? ap.schedule.days.filter((x) => x !== i) : [...ap.schedule.days, i].sort() } })} className={`h-8 w-11 rounded-8 text-12 font-semibold ${ap.schedule.days.includes(i) ? "bg-lime text-dark" : "bg-w5"}`}>
                  {d}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3 text-12">
              <label className="flex flex-col gap-1">
                <span className="text-w60">Videos per day</span>
                <span className="flex gap-1">
                  {[1, 2].map((n) => (
                    <button key={n} onClick={() => setAp({ ...ap, schedule: { ...ap.schedule, perDay: n as 1 | 2 } })} className={pill(ap.schedule.perDay === n)}>{n}</button>
                  ))}
                </span>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-w60">Time</span>
                <input type="time" value={ap.schedule.time} onChange={(e) => setAp({ ...ap, schedule: { ...ap.schedule, time: e.target.value } })} className="h-8 rounded-8 bg-w5 px-2 outline-none" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-w60">First video</span>
                <input type="date" value={ap.schedule.start} onChange={(e) => setAp({ ...ap, schedule: { ...ap.schedule, start: e.target.value } })} className="h-8 rounded-8 bg-w5 px-2 outline-none" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-w60">Make it ahead by</span>
                <Select label="Make ahead" value={String(ap.makeAheadHours)} onChange={(v) => setAp({ ...ap, makeAheadHours: Number(v) })} options={["2", "6", "12", "24", "48"].map((h) => ({ id: h, label: `${h} hours` }))} className="text-12" />
              </label>
            </div>
            <Calendar items={planned.items} y={calendarMonth.y} m={calendarMonth.m} />
          </section>
        )}

        {step === 2 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-20 font-bold">What kind of video?</h2>
            <p className="text-13 text-w60">Every video in this Autopilot uses these settings.</p>
            <div className="grid sm:grid-cols-4 gap-1.5">
              {FORMATS.map((f) => (
                <button key={f.id} onClick={() => setT({ format: f.id })} className={`text-left rounded-10 p-2 ${t.format === f.id ? "bg-white text-dark" : "bg-w5"}`}>
                  <span className="block text-12 font-bold">{f.name}</span>
                  <span className={`block text-[11px] ${t.format === f.id ? "text-dark/60" : "text-w50"}`}>{f.hint}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {STYLES.map((s) => (
                <button key={s.id} onClick={() => setT({ style: s.id })} className={`text-left rounded-8 p-2 text-12 font-semibold ${t.style === s.id ? "bg-white text-dark" : "bg-w5"}`}>{s.name}</button>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-12">
              <label className="flex items-center gap-2">
                <span className="w-24 text-w60">Length</span>
                <input type="range" min={t.format === "short" ? 0.25 : 0.5} max={t.format === "short" ? 1 : 10} step={0.25} value={t.minutes || 1} onChange={(e) => setT({ minutes: Number(e.target.value) })} className="flex-1 accent-[#8db600]" />
                <span className="w-14 text-right">{(t.minutes || 1) < 1 ? `${Math.round((t.minutes || 1) * 60)} s` : `${t.minutes} min`}</span>
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 text-w60">New scene every</span>
                <input type="range" min={3} max={15} value={t.sceneEvery || 8} onChange={(e) => setT({ sceneEvery: Number(e.target.value) })} className="flex-1 accent-[#8db600]" />
                <span className="w-14 text-right">{t.sceneEvery || 8} s</span>
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 text-w60">Image model</span>
                <Select label="Image model" value={t.imageModelId || st.imageModelId} onChange={(v) => setT({ imageModelId: v })} options={imageModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12 flex-1" />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 text-w60">Scenes</span>
                <span className="flex gap-1">
                  <button onClick={() => setT({ motion: "still" })} className={pill(t.motion !== "animated")}>Stills + zoom</button>
                  <button onClick={() => setT({ motion: "animated" })} className={pill(t.motion === "animated")}>Animated</button>
                </span>
              </label>
              {t.motion === "animated" && (
                <label className="flex items-center gap-2">
                  <span className="w-24 text-w60">Video model</span>
                  <Select label="Video model" value={t.videoModelId || st.modelId} onChange={(v) => setT({ videoModelId: v })} options={videoModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12 flex-1" />
                </label>
              )}
              <label className="flex items-center gap-2">
                <span className="w-24 text-w60">Voice</span>
                {aPfs.length ? (
                  <>
                    <Select label="Voice platform" value={vpf?.id || ""} onChange={(v) => setT({ voicePf: v, voiceId: "" })} options={aPfs.map((p) => ({ id: p.id, label: p.name }))} className="text-12 w-28" />
                    <Select label="Voice" value={t.voiceId || ""} onChange={(v) => setT({ voiceId: v, voiceName: voices.find((x) => x.id === v)?.name })} options={voices.map((v) => ({ id: v.id, label: v.name }))} className="text-12 flex-1 min-w-0" />
                  </>
                ) : (
                  <span className="text-w50">Connect Flick or PixVerse in Settings</span>
                )}
              </label>
              <label className="flex items-center gap-2">
                <span className="w-24 text-w60">Pace</span>
                {(["calm", "standard", "energetic"] as const).map((x) => (
                  <button key={x} onClick={() => setT({ pace: x })} className={pill(t.pace === x)}>{x}</button>
                ))}
              </label>
              <div className="flex items-center gap-1 flex-wrap">
                <span className="w-24 text-w60">Captions</span>
                {CAPTIONS.map((c) => (
                  <button key={c.id} onClick={() => setT({ captions: c.id })} className={`h-7 px-2 rounded-6 text-[11px] font-semibold ${t.captions === c.id ? "bg-white text-dark" : "bg-w5"}`}>{c.name}</button>
                ))}
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                <span className="w-24 text-w60">Thumbnail</span>
                {(
                  [
                    ["words", "A few big words"],
                    ["title", "The full title"],
                    ["none", "No thumbnail"],
                  ] as const
                ).map(([id, name]) => (
                  <button key={id} onClick={() => setT({ thumbStyle: id })} className={`h-7 px-2 rounded-6 text-[11px] font-semibold ${(t.thumbStyle || "words") === id ? "bg-white text-dark" : "bg-w5"}`}>{name}</button>
                ))}
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={t.music !== false} onChange={(e) => setT({ music: e.target.checked })} className="accent-[#8db600]" /> Background music
              </label>
              <div className="flex gap-3 flex-wrap">
                {(["subscribe", "like", "comment"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1">
                    <input type="checkbox" checked={!!t.engagement?.[k]} onChange={(e) => setT({ engagement: { subscribe: false, like: false, comment: false, ...t.engagement, [k]: e.target.checked } })} className="accent-[#8db600]" /> {k}
                  </label>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-w50">{sceneCount({ format: t.format || "long", minutes: t.minutes || 1, sceneEvery: t.sceneEvery || 8 })} scenes a video</p>
          </section>
        )}

        {step === 3 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-20 font-bold">Name it and turn it on</h2>
            <input value={ap.name} onChange={(e) => setAp({ ...ap, name: e.target.value })} placeholder="Autopilot name" className="h-10 rounded-10 bg-black/20 px-3 text-14 outline-none" />
            <label className="flex items-center gap-2 text-13">
              <span className="text-w60">Monthly credit cap</span>
              <input type="number" min={0} value={ap.monthlyCap} onChange={(e) => setAp({ ...ap, monthlyCap: Math.max(0, Number(e.target.value)) })} className="w-28 h-9 rounded-8 bg-black/20 px-2 outline-none" />
              <span className="text-w50">Autopilot pauses a video rather than go past this.</span>
            </label>
            <div className="rounded-12 bg-w5 p-3 text-12 flex flex-col gap-1">
              <p className="font-semibold">Pay with</p>
              <PayWith modelId={t.imageModelId || st.imageModelId} />
              <LiveToggle />
            </div>
            <div className="rounded-12 bg-w5 p-3 text-12 flex flex-col gap-2">
              <label className="flex gap-2">
                <input type="checkbox" checked={agree.review} onChange={(e) => setAgree({ ...agree, review: e.target.checked })} className="accent-[#8db600]" /> I'll check each video and post it myself. Autopilot makes the videos and their publish kit; it can't post (no account sign-ins here).
              </label>
              <label className="flex gap-2">
                <input type="checkbox" checked={agree.rights} onChange={(e) => setAgree({ ...agree, rights: e.target.checked })} className="accent-[#8db600]" /> I have the rights to the topics, characters, voices and images I use, and won't use it for misleading or impersonating content.
              </label>
              <p className="text-w50">Autopilot works while this studio is open in a browser tab and the local bridge is running. Videos that fall due while it's closed are made the next time you open it.</p>
            </div>
            <button disabled={!agree.review || !agree.rights || !ap.items.filter((i) => i.title.trim()).length} onClick={turnOn} className="self-start h-11 px-5 rounded-12 bg-lime text-dark font-bold disabled:opacity-40">
              Turn on Autopilot
            </button>
          </section>
        )}

        <div className="flex items-center gap-2 pt-2 border-t border-w5">
          <button disabled={step === 0} onClick={() => setStep(step - 1)} className="h-9 px-4 rounded-10 bg-w5 text-13 disabled:opacity-40">Back</button>
          {busy && <span className="text-12 text-lime">{busy}</span>}
          {msg && <span className="text-12 text-w60">{msg}</span>}
          {step < 3 && (
            <button disabled={step === 0 && !ap.items.length} onClick={() => setStep(step + 1)} className="ml-auto h-9 px-5 rounded-10 bg-lime text-dark text-13 font-bold disabled:opacity-40">Next</button>
          )}
        </div>
      </div>

      <aside className="rounded-16 bg-[#1b2024] border border-w10 p-4 text-12 flex flex-col gap-1.5 h-fit lg:sticky lg:top-2">
        <p className="text-[11px] font-semibold text-w50 tracking-wider">SUMMARY</p>
        <p className="text-24 font-bold">{ap.items.length} <span className="text-12 text-w50 font-normal">videos</span></p>
        {[
          ["Schedule", `${ap.schedule.days.length === 7 ? "Every day" : ap.schedule.days.map((d) => DAY_NAMES[d]).join(" · ")} · ${ap.schedule.time}`],
          ["Runs", planned.items.length ? `${new Date(planned.items[0].postAt).toLocaleDateString()} → ${new Date(planned.items[planned.items.length - 1].postAt).toLocaleDateString()}` : "—"],
          ["Type", FORMATS.find((f) => f.id === t.format)?.name || "—"],
          ["Length", (t.minutes || 1) < 1 ? `${Math.round((t.minutes || 1) * 60)} s` : `${t.minutes} min`],
          ["Style", STYLES.find((s) => s.id === t.style)?.name || "—"],
          ["Voice", t.voiceName || "—"],
          ["Captions", CAPTIONS.find((c) => c.id === t.captions)?.name || "—"],
          ["Music", t.music !== false ? "On" : "Off"],
          ["Each video", st.liveRenders ? `~${per} credits` : `~${per} cr (Live off)`],
          ["All videos", `~${per * ap.items.length} credits`],
          ["Monthly cap", `${ap.monthlyCap} credits`],
          ["Posting", "You post (ready-to-post queue)"],
        ].map(([k, v]) => (
          <p key={k} className="flex justify-between gap-3">
            <span className="text-w50">{k}</span>
            <span className="text-right">{v}</span>
          </p>
        ))}
      </aside>
    </div>
  );

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-4 flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h1 className="font-display font-bold uppercase text-28">Autopilot</h1>
        <div className="ml-auto flex gap-1.5">
          <button onClick={() => setTab("new")} className={pill(tab === "new")}>New Autopilot</button>
          <button onClick={() => setTab("mine")} className={pill(tab === "mine")}>My Autopilots ({st.autopilots.length})</button>
        </div>
      </div>
      {tab === "new" ? wizard : mine}
    </div>
  );
}

function Calendar({ items, y, m }: { items: ApItem[]; y: number; m: number }) {
  const first = new Date(y, m, 1);
  const days = new Date(y, m + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday first
  const byDay = new Map<number, ApItem[]>();
  items.forEach((i) => {
    const d = new Date(i.postAt);
    if (d.getFullYear() === y && d.getMonth() === m) byDay.set(d.getDate(), [...(byDay.get(d.getDate()) || []), i]);
  });
  return (
    <div className="rounded-12 bg-black/20 p-3">
      <p className="text-13 font-semibold mb-2">
        {first.toLocaleString(undefined, { month: "long", year: "numeric" })} · {items.length} videos in total
      </p>
      <div className="grid grid-cols-7 gap-1 text-[10px]">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d} className="text-w40 text-center">{d}</span>
        ))}
        {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
        {Array.from({ length: days }, (_, i) => (
          <div key={i} className={`min-h-[54px] rounded-6 p-1 ${byDay.has(i + 1) ? "bg-lime/15 border border-lime/40" : "bg-w5"}`}>
            <span className="text-w50">{i + 1}</span>
            {(byDay.get(i + 1) || []).map((it) => (
              <p key={it.id} className="line-clamp-2 leading-3 mt-0.5" title={it.title}>{it.title || "Untitled"}</p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function MyAutopilot({ ap }: { ap: Autopilot }) {
  const st = useStudio();
  const save = (x: (a: Autopilot) => Autopilot) => st.update("autopilots", (v) => v.map((a) => (a.id === ap.id ? x(a) : a)));
  const item = (id: string, x: Partial<ApItem>) => save((a) => ({ ...a, items: a.items.map((i) => (i.id === id ? { ...i, ...x } : i)) }));
  const month = new Date().toISOString().slice(0, 7);
  const spent = ap.spentThisMonth.month === month ? ap.spentThisMonth.credits : 0;
  const next = ap.items.filter((i) => i.status === "queued").sort((a, b) => a.postAt - b.postAt)[0];
  return (
    <div className="rounded-16 bg-[#262d32] border border-w5 p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`w-2.5 h-2.5 rounded-full ${ap.paused ? "bg-w30" : "bg-lime"}`} />
        <h2 className="text-18 font-bold">{ap.name}</h2>
        <span className="text-12 text-w50">
          {ap.paused ? "Paused" : next ? `Next: "${next.title}" for ${fmtDate(next.postAt)}` : "No videos queued"} · {spent} of {ap.monthlyCap} cr this month
        </span>
        <div className="ml-auto flex gap-1.5">
          <button onClick={() => save((a) => ({ ...a, paused: !a.paused }))} className={pill(false)}>{ap.paused ? "Resume" : "Pause"}</button>
          <button onClick={() => save((a) => reschedule(a))} className={pill(false)} title="Re-plan queued videos from today">Re-plan dates</button>
          <button onClick={() => confirm(`Delete "${ap.name}"? Videos already made stay in Topic to Video.`) && st.set({ autopilots: st.autopilots.filter((a) => a.id !== ap.id) })} className={pill(false)}>Delete</button>
        </div>
      </div>
      {!st.liveRenders && <p className="text-12 text-[#ff5c9a]">Live mode is off, so nothing is being made. Switch Live on to let Autopilot render.</p>}
      <table className="w-full text-12">
        <thead className="text-w40 text-left">
          <tr>
            <th className="font-normal py-1">Slot</th>
            <th className="font-normal">Topic</th>
            <th className="font-normal">Status</th>
            <th className="font-normal text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {[...ap.items].sort((a, b) => a.postAt - b.postAt).map((i) => {
            const proj = st.topicProjects.find((p) => p.id === i.projectId);
            return (
              <tr key={i.id} className="border-t border-w5 align-top">
                <td className="py-1.5 pr-2 whitespace-nowrap text-w60">{i.postAt ? fmtDate(i.postAt) : "—"}</td>
                <td className="pr-2">
                  {i.status === "queued" ? <input value={i.title} onChange={(e) => item(i.id, { title: e.target.value })} className="w-full bg-transparent outline-none" /> : i.title}
                  {i.error && <p className="text-[11px] text-[#ff5c9a]">{i.error}</p>}
                </td>
                <td className={`pr-2 capitalize ${STATUS_TONE[i.status]}`}>{i.status === "ready" ? "Ready to post" : i.status}</td>
                <td className="text-right whitespace-nowrap">
                  {i.status === "queued" && (
                    <>
                      <button onClick={() => item(i.id, { postAt: Date.now() + ap.makeAheadHours * 3600000 - 1000 })} className="text-lime mr-2">Make now</button>
                      <button onClick={() => item(i.id, { status: "skipped" })} className="text-w50 hover:text-white">Skip</button>
                    </>
                  )}
                  {(i.status === "skipped" || i.status === "failed") && <button onClick={() => item(i.id, { status: "queued", error: undefined, projectId: undefined })} className="text-lime">Queue again</button>}
                  {proj && (
                    <NextLink href="/topic/" onClick={() => st.set({ activeTopic: proj.id })} className="text-lime ml-2">
                      Open / change
                    </NextLink>
                  )}
                  {proj?.exportUrl && (
                    <a href={proj.exportUrl} target="_blank" rel="noreferrer" className="text-[#7cc4ff] ml-2">MP4 ↗</a>
                  )}
                  {i.status === "ready" && <button onClick={() => item(i.id, { status: "posted" })} className="text-w50 hover:text-white ml-2">Mark posted</button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
