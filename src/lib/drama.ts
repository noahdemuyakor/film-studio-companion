"use client";
/** Short Drama's head writer: the Short Drama Studio script skill (stories, season plan, episode scripts) on Claude. */
import { askClaude, claudeFailure } from "./engine";
import { checkScript, scriptCharacters, type ScriptCheck } from "./dramaCheck";
import { STYLES } from "./topic";
import type { CastMember, DramaSeason } from "./types";

/** The app's looks plus the short-drama ones; `world` tells the writer which names, country and clothes fit. */
export const DRAMA_STYLES: { id: string; name: string; hint: string; prompt: string; world?: string }[] = [
  ...STYLES,
  { id: "kdrama", name: "K-Drama", hint: "Seoul, soft glossy light", prompt: "Korean drama still, soft glossy key light, clean pastel grade, elegant modern styling, shallow depth of field", world: "Seoul, Korean names" },
  { id: "anime", name: "Anime", hint: "Japanese animation", prompt: "high-quality anime film still, clean line art, expressive faces, detailed painted background, cinematic light", world: "Japan, Japanese names" },
  { id: "academia", name: "Dark academia", hint: "Old school, wool and libraries", prompt: "dark academia film still, old stone and wood interiors, wool and tweed, warm lamplight, muted brown grade", world: "an old private school or university, UK or US names" },
  { id: "nineties", name: "90s film", hint: "1990s clothes and grain", prompt: "1990s film still, 35mm grain, period clothes and objects, slightly faded warm colours", world: "the 1990s: period clothes and objects" },
  { id: "noir", name: "Noir", hint: "Night, hats, hard light", prompt: "1940s film noir still, hard key light, long shadows, hats and trench coats, high contrast", world: "a 1940s city, hats and coats" },
];

export type DramaStory = { title: string; type: string; line: string; why?: string };

const HOLDS = `You are a strict head writer of vertical micro-dramas for phones. Follow these rules silently and show only the result.
WHAT HOLDS THE VIEWER
- One straight line, here and now, present tense. No flashbacks, no backstory in dialogue. Keep evidence: an object, a line said in front of witnesses.
- The opening is an event you can see without words (something smashed, poured, thrown, a ring pulled off, a door locked) or one line nobody can miss. By second 3 a stranger sees who is wronged, by whom, in front of whom.
- The hero is wronged in public by someone stronger. The stake is simple and physical and can be filmed: thrown out, locked in, taken away, a key, a badge, a chair, an amount said out loud. One goal with a deadline.
- Every event is forced by the one before ("and so", never "meanwhile" or "by chance"). A coincidence may hurt the hero once, at the start; it never helps.
- The villain shows a red flag in their first ten seconds, wants something concrete and never explains themselves in a speech.
- Payback feels as good as the injustice was big and the reversal public: plant the proof in frame early and pay back in front of the same witnesses.
- The hero acts. The turn in the middle is the hero's choice; the cut-off at the end is something the world does to them, one beat before the answer. A twist's seed was on screen earlier, takes one action or one line, and changes who has the power.
- It could really have happened, in the episode's real time. Nobody cries their way through: anger, shock, resolve.
- Never copy a known film, series, short drama or viral video: no plots, scenes, characters or titles. No real people, brands or logos. Leads are adults.
STORY TYPES (what the viewer waits for): Hidden status; Forced deal; Payback; Second chance; Wrong person; Love with the enemy; Secret on a timer; Underdog on stage; Family war; Trap; Dark deal; Snowball lie; Mystery in the room.
Avoid the first thought: a rich man, a debt and a wedding. Locations are places with witnesses. Start from the person's world if they give one. Names are simple, sound different and start with different letters.
Talk to the person in plain words, in the language they wrote in. Never use the words hook, logline, stakes, cliffhanger, beat, arc or payoff.`;

const SHOOTABLE = `HOW TO WRITE SO AI VIDEO SHOOTS IT RIGHT
- Only what can be seen or heard, one or two sentences per action paragraph, one clear action at a time. Feelings through the body: she tears the check in half.
- Write every entrance, exit, handover, sitting down and standing up. Exact physics: which hand, what it touches, where it falls.
- One or two important objects, in frame early. One location, two at most. 2-4 people speak, one at a time; names are said out loud early.
- Nothing has to be read and nothing is shown on a screen: amounts, messages and papers are said out loud. No captions, signs or titles.
- No voice-over, no inner thoughts, no camera or editing words (close-up, cut to, we see, camera). Witnesses are a few described people who never speak, never a crowd.
- Violence is one motion: a slap, a shove, a thrown object. No fights, chases or blood.
- Avoid eating in detail, mirrors, darkness, rain on faces, fire or water as the key event, fine handwork, changing clothes, children or animals as key actors.
FORMAT: plain text, exactly this shape, no bold, no lists, no comments before or after:
<THE SERIES NAME>
EPISODE 1
Vertical 9:16. About 60 seconds. One place. <style>. <country>.
No establishing shot. The episode opens on: <the event>.

CHARACTERS
FULL NAME, 27. Who they are. Skin tone and hair, then two details of clothing.
TWO WITNESSES, both 40. What they wear. They never speak.

SCENE 1. LOCATION. DAY.

Action paragraph.

NAME: Line.

Speaker names are the first name or surname from CHARACTERS, the same every time, in capitals. Every character has an age. A line is 3-8 words; one line may reach 15 at the key moment. Dialogue is in English unless the person asks for another language.`;

const BUDGET: Record<number, string> = {
  60: "60 seconds: 70-90 words of dialogue (never over 100). Opening 0-3 s, pressure to 25, the turn at 25-35, fallout to 55, cut-off.",
  90: "90 seconds: 110-135 words of dialogue (never over 150). Opening 0-3 s, pressure to 40, the turn at 45-55, fallout to 85, cut-off.",
  120: "120 seconds: 145-180 words of dialogue (never over 200). Opening 0-3 s, pressure to 45, first turn near 50, second near 85, cut-off at 115.",
};
const budget = (sec: number) => `${BUDGET[sec] || `${sec} seconds: about ${Math.round(sec * 1.4)} words of dialogue.`} Estimated length = words / 2.7 + 0.3 x lines + 7 + 2 x action paragraphs; it must land at 85-100% of ${sec} seconds, never over.`;

function json<T>(text: string | null): T {
  if (!text) throw new Error(claudeFailure());
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
  } catch {
    throw new Error("Claude's answer couldn't be read. Try again.");
  }
}

/** Five different stories from the person's taste (or Claude's choice), with a recommendation. */
export async function dramaStories(o: { taste: string; world: string; avoid: DramaStory[] }): Promise<{ stories: DramaStory[]; pick: number; why: string }> {
  const r = json<{ stories?: DramaStory[]; pick?: number; why?: string }>(
    await askClaude(
      "Drama stories",
      `${HOLDS}\nGive FIVE stories, each with a different story type, location and key object. From the person's favourites take only the mood and what the viewer waits for. "line" is one sentence built with "→", 4-5 links, ending with a direct line of dialogue. Reply JSON only: {"stories":[{"title":string,"type":string,"line":string}],"pick":number (1-5, the one you recommend),"why":string (one short sentence)}`,
      [`Favourite films, series or short dramas: ${o.taste || "not given, choose for them"}`, `Their world (country, job, audience): ${o.world || "not given"}`, o.avoid.length ? `Already shown, so use other types, locations and objects: ${o.avoid.map((s) => `${s.title} (${s.type}): ${s.line}`).join(" | ")}` : ""].filter(Boolean).join("\n"),
      2500,
    ),
  );
  const stories = (r.stories || []).filter((s) => s?.title && s?.line).slice(0, 5);
  if (!stories.length) throw new Error("Claude gave no stories. Try again.");
  return { stories, pick: Math.min(stories.length, Math.max(1, Number(r.pick) || 1)) - 1, why: r.why || "" };
}

/** The person's own idea, brought to a working state with at most two changes. */
export async function shapeIdea(idea: string, world: string): Promise<DramaStory> {
  const s = json<DramaStory>(
    await askClaude(
      "Drama idea",
      `${HOLDS}\nThe person has their own idea. Keep it and bring it to a working state, replacing no more than two things. Reply JSON only: {"title":string,"type":string,"line":string (one sentence built with "→", 4-5 links, ending with a direct line of dialogue),"why":string (if you changed something: "I'm keeping your idea and changing just ...: ...", naming what and why; otherwise "")}`,
      `Idea: ${idea}\nTheir world: ${world || "not given"}`,
      1200,
    ),
  );
  if (!s.line) throw new Error("Claude's answer couldn't be read. Try again.");
  return s;
}

/** The whole season, episode by episode. */
export async function planSeason(o: { story: DramaStory; count: number; world: string }): Promise<DramaSeason> {
  const r = json<Partial<DramaSeason>>(
    await askClaude(
      "Season plan",
      `${HOLDS}
SEASON PLAN
- One main goal with a deadline, one main enemy who presses harder each episode, a second line (romance or alliance), one new person per four episodes who makes things harder, and one promised moment that is never spent before the finale.
- Episode 1 is never setup: a complete humiliation and a first small strike back. Then each episode: the enemy strikes, the hero answers, a new threat. Midpoint: a false victory, then someone stronger walks in. Three quarters: they lose everything gained. Finale: enemies fall from smallest to biggest, the goal is resolved on screen, the last moment mirrors the first. 4 episodes: opening, strike, loss, finale. 8: midpoint in 4, loss in 5-6. 12: midpoint in 6, loss in 9.
- Each episode is understandable alone, starts the second the last one cut off, has one twist and one small win, and cuts off in a different way from the one before (the truth came out; a decision is demanded; danger walked in; everything flipped; the wrong person saw it; time ran out).
- Each "story" is a 3-5 sentence mini-story: who did what, why, what they got back, one or two direct lines of dialogue, and the last sentence is where it cuts off.
Reply JSON only: {"title":string,"goal":string (the hero's goal and deadline),"who":string ("Name: role; Name: role"),"plan":[{"title":string,"story":string}]}`,
      `Story: ${o.story.title} (${o.story.type}). ${o.story.line}\nTheir world: ${o.world || "not given"}\nEpisodes: exactly ${o.count}`,
      6000,
    ),
  );
  const plan = (r.plan || []).filter((p) => p?.story).map((p, i) => ({ title: p.title || `Episode ${i + 1}`, story: p.story }));
  if (!plan.length) throw new Error("Claude gave no episode plan. Try again.");
  return { id: `season_${Date.now().toString(36)}`, title: r.title || o.story.title, line: o.story.line, type: o.story.type, goal: r.goal || "", who: r.who || "", plan, world: o.world };
}

const clean = (t: string) => t.replace(/^```\w*\n?/gm, "").replace(/\*\*/g, "").trim();
const looksRight = (t: string) => /^\s*CHARACTERS/im.test(t) && /^\s*SCENE\s+\d/im.test(t);
const bad = (c: ScriptCheck) => c.findings.filter((f) => f.level === "error").length * 10 + c.findings.length;

/** Check the script and let Claude correct what the checker found, at most twice. The best version wins. */
async function polish(script: string, seconds: number, onStage: (t: string) => void, all = false): Promise<string> {
  let best = script;
  for (let i = 0; i < 2; i++) {
    const c = checkScript(best, seconds);
    const todo = c.findings.filter((f) => all || f.level === "error" || /^(too long|short|a lot|little)/.test(f.text));
    if (!todo.length) break;
    onStage(`Checking the script: fixing ${todo.length} thing${todo.length > 1 ? "s" : ""}…`);
    const t = await askClaude(
      "Script check",
      `${SHOOTABLE}\n${budget(seconds)}\nCorrect ONLY what the checker found. Keep the story, the order of events and every other line as they are. Reply with the full corrected script only.`,
      `Checker: ${c.words} words, ${c.lines} lines, about ${c.seconds} s.\n${c.findings.map((f) => `${f.level.toUpperCase()}: ${f.text}`).join("\n")}\n\nScript:\n${best}`,
      4000,
    );
    if (!t && all) throw new Error(claudeFailure());
    if (!t || !looksRight(t)) break; // keep the version we have
    const next = clean(t);
    if (bad(checkScript(next, seconds)) >= bad(c)) break;
    best = next;
  }
  return best;
}

/** The checker's findings, corrected by Claude on request. Gives the same script back when nothing got better. */
export async function fixScript(script: string, seconds: number, onStage: (t: string) => void): Promise<string> {
  return polish(script, seconds, onStage, true);
}

/** One episode of the season, written in the site's script format and checked. `previous` is this season's scripts in order. */
export async function writeEpisode(o: { season: DramaSeason; no: number; seconds: number; style: string; previous: string[]; onStage?: (t: string) => void }): Promise<string> {
  const style = DRAMA_STYLES.find((s) => s.id === o.style) || DRAMA_STYLES[0];
  const here = o.season.plan[o.no - 1];
  const known = new Map(o.previous.flatMap((p) => scriptCharacters(p)).map((c) => [c.name.toUpperCase(), c.line] as const));
  const t = await askClaude(
    `Episode ${o.no} script`,
    `${HOLDS}\n${SHOOTABLE}\n${budget(o.seconds)}\nReply with the script only.`,
    [
      `Series: ${o.season.title}. ${o.season.line}`,
      o.season.goal && `Goal: ${o.season.goal}`,
      o.season.who && `Who is who: ${o.season.who}`,
      `Their world: ${o.season.world || style.world || "choose what fits the story"}`,
      `Style: ${style.name}${style.world && !o.season.world ? ` (${style.world})` : ""}`,
      `Plan:\n${o.season.plan.map((p, i) => `${i + 1}. ${p.title}: ${p.story}`).join("\n")}`,
      `Write EPISODE ${o.no}${here ? `: ${here.title}. Follow its plan.` : ", continuing after the plan."}`,
      o.previous.length ? `It opens on the reaction to the previous cut-off, in the same moment, and answers it within 10 seconds. Copy these character lines word for word for whoever returns:\n${[...known.values()].join("\n")}\n\nThe episodes before it:\n${o.previous.slice(-2).join("\n\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    4000,
  );
  if (!t) throw new Error(claudeFailure());
  if (!looksRight(t)) throw new Error("Claude's answer wasn't a script. Try again.");
  const done = await polish(clean(t), o.seconds, o.onStage || (() => {}));
  // the look is drawn from these lines, so a returning character keeps exactly the same one
  return scriptCharacters(done).reduce((s, c) => (known.has(c.name.toUpperCase()) ? s.replace(c.line, () => known.get(c.name.toUpperCase())!) : s), done);
}

/** The person's finished script, brought into the format only: the story, the order and the dialogue stay theirs. */
export async function adaptScript(o: { script: string; seconds: number; style: string }): Promise<{ understood: string; changed: string; problem: string; script: string }> {
  const t = await askClaude(
    "Script fitting",
    `${SHOOTABLE}\n${budget(o.seconds)}
The person has a finished script. Only fit it to this format: don't touch the story, the order of events, names, country or who says what. Give every character an age and looks, turn feelings into actions, say out loud anything shown on a screen, remove camera words, voice-over and on-screen text, and trim words to the length. If it can't fit in one episode, split it into several "EPISODE N" parts in the same text, each with its own header and CHARACTERS. If something breaks the episode (no conflict, relies on memories, a crowd, a fight), don't change the story: name it under PROBLEM with one suggested replacement.
Reply exactly in this form, in the person's language except the script:
UNDERSTOOD: the story in 2-3 sentences
CHANGED: one line on what you changed
PROBLEM: one sentence, or none
SCRIPT:
<the script>`,
    `Style: ${(DRAMA_STYLES.find((s) => s.id === o.style) || DRAMA_STYLES[0]).name}\n\nScript:\n${o.script.slice(0, 40000)}`,
    8000,
  );
  if (!t) throw new Error(claudeFailure());
  const at = t.search(/^\W*SCRIPT:/m);
  const script = at < 0 ? "" : clean(t.slice(at).replace(/^\W*SCRIPT:\W*\n?/, ""));
  if (!looksRight(script)) throw new Error("Claude's answer wasn't a script, so yours was left as it is. Try again.");
  const part = (k: string) => (t.slice(0, at).match(new RegExp(`${k}:\\s*([\\s\\S]*?)(?=\\n\\W*(?:CHANGED|PROBLEM):|$)`))?.[1] || "").trim();
  return { understood: part("UNDERSTOOD"), changed: part("CHANGED"), problem: /^none\.?$/i.test(part("PROBLEM")) ? "" : part("PROBLEM"), script };
}

/** Looks and outfits for characters that have none yet, taken from the script, or invented to suit the name when there is none. Returns only what Claude filled in. */
export async function describeCast(script: string, cast: CastMember[]): Promise<{ name: string; role: string; look: string; outfit: string }[]> {
  const text = await askClaude(
    "Cast looks",
    'You are the casting and costume designer of a short drama. For each named character give a role (2-5 words), a look (age, skin tone, hair, build, distinctive features; one sentence a portrait artist can draw) and an outfit (one phrase) that fit the script and its setting. Follow anything the script states. Reply JSON only: {"cast":[{"name":string,"role":string,"look":string,"outfit":string}]}',
    `Characters: ${cast.map((c) => `${c.name} (${c.role || "role open"})`).join(", ")}\n\n${script.trim() ? `Script:\n${script.slice(0, 12000)}` : "There is no script yet: invent a distinct, believable look for each one that suits the name. Use each name exactly as given."}`,
    1500,
  );
  try {
    const j = JSON.parse(text!.slice(text!.indexOf("{"), text!.lastIndexOf("}") + 1));
    return Array.isArray(j.cast) ? j.cast : [];
  } catch {
    return [];
  }
}

/** Frame shapes an episode can be made in. */
export const DRAMA_SHAPES = [
  { id: "9:16", label: "9:16 Vertical", hint: "TikTok, Reels, Shorts" },
  { id: "4:5", label: "4:5 Portrait", hint: "Instagram and Facebook feed" },
  { id: "3:4", label: "3:4 Portrait", hint: "Classic portrait" },
  { id: "1:1", label: "1:1 Square", hint: "Square feed" },
  { id: "4:3", label: "4:3 Classic", hint: "Old TV" },
  { id: "16:9", label: "16:9 Wide", hint: "YouTube, TV" },
  { id: "21:9", label: "21:9 Cinema", hint: "Widescreen film" },
];
/** Video models film tall, square or wide; the finished episode is cropped to the chosen shape. */
export const filmShape = (aspect: string) => {
  const [w, h] = aspect.split(":").map(Number);
  return w === h ? "1:1" : w < h ? "9:16" : "16:9";
};
