/** The Short Drama script checker: dialogue words, length estimate and things AI video renders badly. A port of check_script.py. */

export type Finding = { level: "error" | "warn"; text: string };
export type ScriptCheck = { words: number; lines: number; speakers: string[]; seconds: number; target: number; findings: Finding[] };
export type ScriptCharacter = { name: string; age: number | null; line: string; role: string; look: string };

const LIMITS: Record<number, [number, number, number]> = { 60: [70, 90, 100], 90: [110, 135, 150], 120: [145, 180, 200] };
const DIALOGUE = /^(\p{Lu}[\p{Lu} .'’\-]{0,40}?)(?:\s*\([^)]*\))?:\s*(.+)$/u;
const SCENE = /^(SCENE\s+\d+|INT\.|EXT\.|INT\/EXT)/i;
const CHAR_LINE = /^(\p{Lu}[\p{Lu} .'’\-]+?),\s*(?:both\s+|all\s+)?(\d{1,3})s?\b\.?\s*(.*)$/u;
const countWords = (t: string) => (t.match(/[\p{L}\p{N}'’]+(?:-[\p{L}\p{N}'’]+)*/gu) || []).length;

const RISKS: [Finding["level"], RegExp, string][] = [
  ["error", /\b(close[- ]?up|cut to|fade (in|out|to)|dissolve|pov|slow[- ]motion|we see|camera|pan(s|ning)? to|zoom|montage|wide shot|insert shot|smash cut)\b/gi, "camera or editing words"],
  ["error", /\b(v\.?o\.?|voice[- ]?over|o\.?s\.?|narrator|inner voice|thinks to (her|him)self)\b/gi, "voice-over or inner thoughts"],
  ["error", /\b(flashback|years? (ago|earlier)|back then|remembers|memory of)\b/gi, "flashback or backstory"],
  ["error", /\b(caption|title card|subtitle|on[- ]screen text|text reads|sign reads|super:)/gi, "text on screen"],
  ["warn", /\b(phone screen|screen shows|on (the|her|his) (phone|screen|laptop|tv|monitor)|reads the (message|text|email)|texts? (her|him)|scrolls)\b/gi, "something shown on a screen (say it out loud instead)"],
  ["warn", /\b(crowd|everyone (cheers|gasps|claps|laughs)|the whole (room|office|hall)|guests (cheer|gasp|clap)|dozens|hundreds|audience)\b/gi, "a crowd (use 2-4 described witnesses)"],
  ["warn", /\b(cr(y|ies|ying)|sob(s|bing)?|tears? (roll|stream|run)|weeps?)\b/gi, "crying (one moment at most, then action)"],
  ["warn", /\b(fight(s|ing)?|punch(es)?|kicks? (him|her)|chase[sd]?|stab|blood|gun|shoots?)\b/gi, "violence beyond a slap or a shove"],
  ["warn", /\b(she|he|they) (feels?|realizes?|wonders?|thinks?|knows?|decides? to)\b/gi, "a feeling instead of an action"],
  ["warn", /\b(mirror|reflection|in the dark|pitch black)\b/gi, "renders poorly (mirrors, darkness)"],
];

/** "NORA CROSS, 27. Daughter of the late owner. Black dress, hair tied back." lines under CHARACTERS */
export function scriptCharacters(script: string): ScriptCharacter[] {
  const out: ScriptCharacter[] = [];
  let on = false;
  for (const raw of script.split(/\r?\n/)) {
    const ln = raw.trim();
    if (/^CHARACTERS:?$/i.test(ln)) on = true;
    else if (SCENE.test(ln) || /^EPISODE\s+\d+/i.test(ln)) on = false;
    else if (on && ln) {
      const m = ln.match(CHAR_LINE);
      const rest = (m ? m[3] : ln.slice(ln.indexOf(",") + 1)).trim();
      const parts = rest.split(/(?<=\.)\s+/).filter(Boolean);
      out.push({ name: (m ? m[1] : ln.split(",")[0]).trim(), age: m ? Number(m[2]) : null, line: ln, role: parts.length > 1 ? parts[0].replace(/\.$/, "") : "", look: (parts.length > 1 ? parts.slice(1) : parts).join(" ") });
    }
  }
  return out;
}

/** One file with several "EPISODE N" headings becomes one script each; lines above the first heading go with every one. */
export function splitEpisodes(script: string): string[] {
  const at = [...script.matchAll(/^[ \t]*EPISODE\s+\d+\b.*$/gim)].map((m) => m.index!);
  if (at.length < 2) return [script.trim()];
  const head = script.slice(0, at[0]).trim();
  return at.map((a, i) => [head, script.slice(a, at[i + 1]).trim()].filter(Boolean).join("\n"));
}

export function checkScript(script: string, target: number): ScriptCheck {
  const [lo, hi, top] = LIMITS[target] || [Math.round(target * 1.2), Math.round(target * 1.5), Math.round(target * 1.67)];
  const chars = scriptCharacters(script);
  const dlg: [string, string][] = [];
  const places = new Set<string>();
  let action = 0;
  let started = false;
  for (const raw of script.split(/\r?\n/)) {
    const ln = raw.trim();
    if (!ln || ln.startsWith("```")) continue;
    if (SCENE.test(ln)) {
      started = true;
      places.add(ln.replace(/^SCENE\s+\d+\.?\s*/i, "").trim().toUpperCase());
      continue;
    }
    if (!started) continue;
    const m = ln.match(DIALOGUE);
    if (m) dlg.push([m[1].trim(), m[2].trim()]);
    else action++;
  }
  const words = dlg.reduce((a, [, t]) => a + countWords(t), 0);
  const speakers = [...new Set(dlg.map(([s]) => s))].sort();
  const seconds = words / 2.7 + 0.3 * dlg.length + 3 + 2 * action + 4;
  const f: Finding[] = [];
  const flag = (level: Finding["level"], text: string) => f.push({ level, text });
  if (words > top) flag("error", `too much dialogue: ${words} words, the most is ${top}`);
  else if (words > hi) flag("warn", `a lot of dialogue: ${words} words, aim for ${lo}-${hi}`);
  else if (words < lo * 0.8) flag("warn", `little dialogue: ${words} words, aim for ${lo}-${hi}`);
  if (seconds > target) flag(seconds > target * 1.1 ? "error" : "warn", `too long: about ${Math.round(seconds)} s for a ${target} s episode`);
  else if (seconds < target * 0.8) flag("warn", `short: about ${Math.round(seconds)} s for a ${target} s episode`);
  if (speakers.length < 2 || speakers.length > 4) flag("warn", `${speakers.length} people speak (2-4 works best)`);
  if (places.size > 2) flag("error", `${places.size} locations (2 at most)`);
  if (chars.length > 8) flag("error", `${chars.length} characters (8 at most)`);
  if (!/no establishing shot/i.test(script.slice(0, Math.max(0, script.search(/^[ \t]*CHARACTERS/im)) || 600))) flag("error", "the header doesn't say what the episode opens on (\"No establishing shot. The episode opens on: ...\")");
  if (!chars.length) flag("error", "no CHARACTERS list, so nobody has an age or a look");
  chars.filter((c) => c.age === null).forEach((c) => flag("error", `${c.name} has no age`));
  speakers.filter((s) => chars.length && !chars.some((c) => c.name.toUpperCase().includes(s.toUpperCase()))).forEach((s) => flag("warn", `${s} speaks but isn't in CHARACTERS`));
  dlg.forEach(([s, t]) => {
    const n = countWords(t);
    if (n > 15) flag("error", `${s} has a ${n}-word line (15 at most): "${t.slice(0, 50)}"`);
    else if (n > 8) flag("warn", `${s} has a ${n}-word line (3-8 works best): "${t.slice(0, 50)}"`);
  });
  RISKS.forEach(([level, re, label]) => {
    const hits = [...new Set([...script.matchAll(re)].map((m) => m[0].toLowerCase()))];
    if (hits.length) flag(level, `${label}: ${hits.slice(0, 5).join(", ")}`);
  });
  return { words, lines: dlg.length, speakers, seconds: Math.round(seconds), target, findings: f };
}
