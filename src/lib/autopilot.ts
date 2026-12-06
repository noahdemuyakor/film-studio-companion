"use client";
/**
 * Autopilot: a list of topics, a posting schedule and one set of video settings. Each video is made ahead of its
 * slot with the Topic-to-Video pipeline and lands in a "ready to post" queue with its MP4 and publish kit.
 * Posting is yours (no account sign-ins here). It runs while the studio is open in a browser tab and the local
 * bridge is running, and never spends past the monthly credit cap you set.
 */
import { useStudio } from "./store";
import { newTopicProject, type TopicProject } from "./topic";
import { estimateTopicCost, runTopicProject } from "./topicRun";
import { uid } from "./util";

export type ApStatus = "queued" | "making" | "ready" | "posted" | "skipped" | "failed";
export interface ApItem {
  id: string;
  title: string;
  postAt: number; // planned posting time (ms)
  status: ApStatus;
  projectId?: string;
  error?: string;
  madeAt?: number;
}
export interface Autopilot {
  id: string;
  name: string;
  niche: string;
  items: ApItem[];
  schedule: { days: number[]; perDay: 1 | 2; time: string; start: string }; // days: 0=Sun..6=Sat; start: yyyy-mm-dd
  makeAheadHours: number;
  template: Partial<TopicProject>; // video settings every item uses
  monthlyCap: number; // credits per calendar month
  spentThisMonth: { month: string; credits: number };
  paused: boolean;
  createdAt: number;
}

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export function newAutopilot(p: Partial<Autopilot> = {}): Autopilot {
  const tomorrow = new Date(Date.now() + 86400000);
  return {
    id: uid("ap"),
    name: "My channel",
    niche: "",
    items: [],
    schedule: { days: [1, 3, 5], perDay: 1, time: "18:00", start: tomorrow.toISOString().slice(0, 10) },
    makeAheadHours: 24,
    template: { format: "long", style: "cinematic", minutes: 1, sceneEvery: 8, pace: "standard", captions: "clean", music: true, motion: "still", engagement: { subscribe: true, like: false, comment: true } },
    monthlyCap: 500,
    spentThisMonth: { month: monthKey(), credits: 0 },
    paused: false,
    createdAt: Date.now(),
    ...p,
  };
}

/** Posting slots from the schedule, in order, for `count` videos. */
export function slots(s: Autopilot["schedule"], count: number): number[] {
  const out: number[] = [];
  const [hh, mm] = s.time.split(":").map(Number);
  const d = new Date(`${s.start}T00:00:00`);
  if (!s.days.length) return out;
  for (let guard = 0; out.length < count && guard < 800; guard++) {
    if (s.days.includes(d.getDay())) {
      for (let k = 0; k < s.perDay && out.length < count; k++) {
        const t = new Date(d);
        t.setHours((hh || 0) + k * 4, mm || 0, 0, 0); // a second daily video 4 hours after the first
        out.push(t.getTime());
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Give the queued items the schedule's slots, in list order (made/ready items keep theirs). */
export function reschedule(ap: Autopilot): Autopilot {
  const open = ap.items.filter((i) => i.status === "queued");
  const fixed = ap.items.filter((i) => i.status !== "queued");
  const after = Math.max(Date.now(), ...fixed.map((i) => i.postAt));
  const times = slots(ap.schedule, open.length + fixed.length + 60).filter((t) => t > after - 1);
  let k = 0;
  return { ...ap, items: ap.items.map((i) => (i.status === "queued" ? { ...i, postAt: times[k++] ?? i.postAt } : i)) };
}

export const perVideoCost = (ap: Autopilot) => estimateTopicCost(newTopicProject({ ...ap.template, topic: "x" }));

const save = (id: string, x: (a: Autopilot) => Autopilot) => useStudio.getState().update("autopilots", (v) => v.map((a) => (a.id === id ? x(a) : a)));
const saveItem = (apId: string, itemId: string, x: Partial<ApItem>) => save(apId, (a) => ({ ...a, items: a.items.map((i) => (i.id === itemId ? { ...i, ...x } : i)) }));

let running = false;
/** One pass: make the next due video of any running Autopilot. Safe to call often; one video at a time. */
export async function autopilotTick(onLine: (l: string) => void = () => {}): Promise<void> {
  if (running) return;
  const st = useStudio.getState();
  if (!st.liveRenders) return; // never render placeholders for real slots
  const now = Date.now();
  for (const ap of st.autopilots) {
    if (ap.paused) continue;
    const month = monthKey();
    const spent = ap.spentThisMonth.month === month ? ap.spentThisMonth.credits : 0;
    const due = ap.items.filter((i) => i.status === "queued" && i.postAt - ap.makeAheadHours * 3600000 <= now).sort((a, b) => a.postAt - b.postAt)[0];
    if (!due) continue;
    const cost = perVideoCost(ap);
    if (spent + cost > ap.monthlyCap) {
      saveItem(ap.id, due.id, { error: `Waiting: this video (~${cost} cr) would pass the ${ap.monthlyCap} cr monthly cap (${spent} used).` });
      continue;
    }
    running = true;
    const project = newTopicProject({ ...ap.template, topic: due.title, autopilotId: ap.id });
    st.update("topicProjects", (v) => [project, ...v]);
    saveItem(ap.id, due.id, { status: "making", projectId: project.id, error: undefined });
    const before = useStudio.getState().platforms.reduce((a, p) => a + (p.enabled ? p.balance : 0), 0);
    try {
      onLine(`Autopilot "${ap.name}": making "${due.title}"…`);
      await runTopicProject(project.id, onLine, () => !!useStudio.getState().autopilots.find((a) => a.id === ap.id)?.paused);
      const after = useStudio.getState().platforms.reduce((a, p) => a + (p.enabled ? p.balance : 0), 0);
      const used = Math.max(0, Math.round(before - after)) || cost;
      save(ap.id, (a) => ({ ...a, spentThisMonth: { month, credits: (a.spentThisMonth.month === month ? a.spentThisMonth.credits : 0) + used } }));
      saveItem(ap.id, due.id, { status: "ready", madeAt: Date.now() });
      onLine(`Autopilot: "${due.title}" is ready to post.`);
    } catch (e) {
      saveItem(ap.id, due.id, { status: "failed", error: e instanceof Error ? e.message : String(e) });
    }
    running = false;
    return; // one video per tick
  }
}

export const isAutopilotBusy = () => running;
