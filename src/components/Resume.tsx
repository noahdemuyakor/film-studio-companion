"use client";
import { useEffect } from "react";
import { checkJob } from "@/lib/adapters";
import { liveNow } from "@/lib/live";
import { useStudio } from "@/lib/store";
import type { Shot } from "@/lib/types";

const LISTS = ["images", "shots"] as const;
const busyState = (s: Shot) => s.status === "rendering" || s.status === "compiling";

/** Collects renders that were still going (slow ones, or cut off by a reload) and shows them as soon as they're ready. */
export default function Resume() {
  useEffect(() => {
    let running = false;
    let closed = false;
    const put = (list: (typeof LISTS)[number], id: string, patch: Partial<Shot>) => useStudio.getState().update(list, (v) => v.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    // nothing from a previous visit is still being waited on, and without a job id it can't be collected
    const settle = () =>
      LISTS.forEach((list) =>
        useStudio.getState()[list].filter((s) => busyState(s) && !s.pending && !liveNow.has(s.id)).forEach((s) => put(list, s.id, { status: "error", error: "Interrupted when the app closed. If it reached the platform, you'll find it in that platform's library." })),
      );
    const check = async () => {
      if (running || closed) return;
      running = true;
      for (const list of LISTS) {
        for (const s of useStudio.getState()[list].filter((x) => x.pending && busyState(x) && !liveNow.has(x.id))) {
          const pf = useStudio.getState().platforms.find((p) => p.id === s.pending!.platformId);
          if (!pf?.enabled || pf.status !== "connected") continue;
          try {
            const url = await checkJob(pf, s.pending!);
            if (url) put(list, s.id, { status: "done", resultUrl: url, simulated: false, pending: undefined, error: undefined });
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            // a connection that is down for a moment is not the render failing: try again later
            if (/failed|cancel/i.test(msg) && !/fetch|network|bridge|timed out/i.test(msg)) put(list, s.id, { status: "error", error: msg, pending: undefined });
          }
        }
      }
      running = false;
    };
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer) return;
      settle();
      void check();
      timer = setInterval(check, 20000);
    };
    const unsub = useStudio.persist.onFinishHydration(start);
    if (useStudio.persist.hasHydrated()) start();
    return () => {
      closed = true;
      unsub();
      if (timer) clearInterval(timer);
    };
  }, []);
  return null;
}
