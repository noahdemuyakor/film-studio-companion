"use client";
/** Short Drama helpers: Claude writes a vertical micro-drama episode the breakdown can read. */
import { askClaude } from "./engine";
import type { CastMember } from "./types";

export const GENRES_DRAMA = ["Romance", "Revenge", "Family drama", "Thriller", "Mystery", "Comedy", "Fantasy", "Horror", "Office drama", "Coming of age"];

/** An episode script in screenplay form (INT./EXT. headings, NAME: dialogue), so the breakdown can split it. */
export async function writeDramaScript(o: { idea: string; genre: string; minutes: number; setting?: string; previous?: { title: string; logline: string; script: string } }): Promise<{ title: string; script: string; mode: "live" | "local" }> {
  const words = Math.round(o.minutes * 60 * 2.3);
  const text = await askClaude("Episode script", 
    [
      "You write vertical short dramas (micro-dramas for phones, like ReelShort or DramaBox). Write ONE episode as a screenplay.",
      "Format strictly: a first line 'TITLE: <episode title>', then scenes that start with INT. or EXT. headings, short action lines, and dialogue as 'NAME: line' (NAME in capitals).",
      `About ${words} words, ${Math.max(2, Math.round(o.minutes * 2))}-${Math.max(3, Math.round(o.minutes * 3))} scenes, 2-4 characters with clear names.`,
      "Open on a strong hook in the first 5 seconds, keep scenes short and visual, raise the stakes, and end on a cliffhanger that makes people want the next episode.",
      "No camera directions in brackets, no stage notes about music. Make it emotional and specific, not generic.",
    ].join(" "),
    [`Genre: ${o.genre}`, o.setting ? `Setting: ${o.setting}` : "", o.previous ? `This is the NEXT episode after "${o.previous.title}" (${o.previous.logline}). Continue the same characters and story. Previous script ending:\n${o.previous.script.slice(-1500)}` : `Idea: ${o.idea}`].filter(Boolean).join("\n"),
    3500,
  );
  if (text && /INT\.|EXT\./.test(text)) {
    const title = text.match(/^TITLE:\s*(.+)$/m)?.[1]?.trim() || o.idea.slice(0, 60) || "Episode";
    return { title, script: text.replace(/^TITLE:.*\n?/m, "").trim(), mode: "live" };
  }
  // without Claude: a tiny scaffold the user can fill in
  return {
    title: o.idea.slice(0, 60) || "Episode 1",
    script: `INT. ${o.setting?.toUpperCase() || "APARTMENT"} - NIGHT\n\n${o.idea || "Two people with a secret meet again."}\n\nAMA: I didn't think you'd come back.\nKOFI: I didn't have a choice. They know.\n\nEXT. STREET - NIGHT\n\nAma runs into the rain.\n\nAMA: Then we run.`,
    mode: "local",
  };
}

/** Looks and outfits for characters that have none yet, taken from the script. Returns only what Claude filled in. */
export async function describeCast(script: string, cast: CastMember[]): Promise<{ name: string; role: string; look: string; outfit: string }[]> {
  const text = await askClaude(
    "Cast looks",
    'You are the casting and costume designer of a short drama. For each named character give a role (2-5 words), a look (age, skin tone, hair, build, distinctive features; one sentence a portrait artist can draw) and an outfit (one phrase) that fit the script and its setting. Follow anything the script states. Reply JSON only: {"cast":[{"name":string,"role":string,"look":string,"outfit":string}]}',
    `Characters: ${cast.map((c) => c.name).join(", ")}\n\nScript:\n${script.slice(0, 12000)}`,
    1500,
  );
  try {
    const j = JSON.parse(text!.slice(text!.indexOf("{"), text!.lastIndexOf("}") + 1));
    return Array.isArray(j.cast) ? j.cast : [];
  } catch {
    return [];
  }
}
