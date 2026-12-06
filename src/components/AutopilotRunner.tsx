"use client";
import NextLink from "next/link";
import { useEffect, useState } from "react";
import { useStudio } from "@/lib/store";
import { autopilotTick } from "@/lib/autopilot";

/** Checks once a minute, on any page, whether an Autopilot video is due and makes it. Shows a small status pill. */
export default function AutopilotRunner() {
  const active = useStudio((s) => s.autopilots.filter((a) => !a.paused && a.items.some((i) => i.status === "queued" || i.status === "making")).length);
  const making = useStudio((s) => s.autopilots.flatMap((a) => a.items).find((i) => i.status === "making"));
  const [line, setLine] = useState("");
  useEffect(() => {
    if (!active) return;
    const tick = () => autopilotTick(setLine).catch((e) => setLine(String(e)));
    const first = setTimeout(tick, 8000);
    const id = setInterval(tick, 60000);
    return () => (clearTimeout(first), clearInterval(id));
  }, [active]);
  if (!active && !making) return null;
  return (
    <NextLink href="/autopilot/" title={line || "Autopilot is on"} className="hidden lg:flex items-center gap-1.5 h-6 px-2 rounded-6 bg-w5 text-[11px] font-semibold text-w60 hover:text-white max-w-[220px]">
      <span className={`w-1.5 h-1.5 rounded-full ${making ? "bg-lime animate-pulse" : "bg-lime"}`} />
      <span className="truncate">{making ? `Making: ${making.title}` : "Autopilot on"}</span>
    </NextLink>
  );
}
