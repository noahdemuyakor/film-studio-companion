/** Files that take work out of the app: an editing-app timeline, a shot list and a printable storyboard. */
import type { Clip, Episode, TrackId } from "./types";

const esc = (s: string) => String(s ?? "").replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SIZE: Record<string, [number, number]> = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "3:4": [1080, 1440], "4:3": [1440, 1080], "21:9": [2520, 1080] };
const EXT: Record<TrackId, string> = { video: "mp4", dialogue: "mp3", sfx: "mp3", music: "mp3" };

export function mediaName(c: Clip, n: number) {
  const path = c.url && !c.url.startsWith("data:") ? c.url.split(/[?#]/)[0].split("/").pop() || "" : "";
  const ext = path.match(/\.(mp4|mov|webm|m4v|mp3|wav|m4a|png|jpg|jpeg|webp)$/i)?.[1] || EXT[c.track];
  return `${c.track}-${String(n).padStart(2, "0")}.${ext.toLowerCase()}`;
}

/** Final Cut Pro 7 XML (xmeml), which Premiere Pro and DaVinci Resolve import. Clips with no media become markers. */
export function timelineXml(clips: Clip[], aspect: string, name = "final-cut", fps = 24) {
  const [w, h] = SIZE[aspect] || SIZE["16:9"];
  const f = (s: number) => Math.round(s * fps);
  const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const total = f(Math.max(0, ...sorted.map((c) => c.start + c.duration)));
  const track = (id: TrackId) => {
    let n = 0;
    const items = sorted
      .filter((c) => c.track === id && c.url)
      .map((c) => {
        const file = mediaName(c, ++n);
        const len = Math.max(1, f(c.start + c.duration) - f(c.start));
        const media = id === "video" ? "<video/>" : "<audio/>";
        return `<clipitem id="${id}-${n}"><name>${esc(c.label)}</name><duration>${len}</duration>${rate}<start>${f(c.start)}</start><end>${f(c.start) + len}</end><in>0</in><out>${len}</out><file id="file-${id}-${n}"><name>${esc(file)}</name><pathurl>${esc(file)}</pathurl>${rate}<duration>${len}</duration><media>${media}</media></file></clipitem>`;
      });
    return `<track>${items.join("")}</track>`;
  };
  const markers = sorted
    .filter((c) => !c.url)
    .map((c) => `<marker><name>${esc(c.label)}</name><comment>${esc(c.subtitle || "No media yet")}</comment><in>${f(c.start)}</in><out>${f(c.start + c.duration)}</out></marker>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="seq-1"><name>${esc(name)}</name><duration>${total}</duration>${rate}<media><video><format><samplecharacteristics>${rate}<width>${w}</width><height>${h}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>${track("video")}</video><audio>${(["dialogue", "sfx", "music"] as TrackId[]).map(track).join("")}</audio></media>${markers}</sequence></xmeml>
`;
}

/** A spreadsheet must never run a cell as a formula. */
const cell = (v: unknown) => {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

export function shotListCsv(ep: Episode) {
  const rows: unknown[][] = [["Scene", "Scene title", "Location", "Shot", "Shot type", "Camera move", "Seconds", "Characters", "Description", "Status"]];
  ep.scenes.forEach((sc, i) => sc.shots.forEach((s, k) => rows.push([i + 1, sc.title, sc.location, k + 1, s.shotType, s.movement, s.duration, s.characters.join(", "), s.description, s.videoUrl ? "Shot" : "To do"])));
  // the BOM makes Excel read accents correctly
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** A page to open and print (or save as PDF). */
export function storyboardHtml(ep: Episode) {
  const ratio = (ep.aspect || "9:16").replace(":", "/");
  const scenes = ep.scenes
    .map((sc, i) => {
      const shots = sc.shots
        .map((s, k) => {
          const pic = s.videoUrl && /^(https?:|blob:|data:video\/)/.test(s.videoUrl) ? `<video src="${esc(s.videoUrl)}" muted preload="auto"></video>` : s.stillUrl && /^(https?:|blob:|data:image\/)/.test(s.stillUrl) ? `<img src="${esc(s.stillUrl)}" alt="">` : `<span>Shot ${k + 1}</span>`;
          return `<figure><div class="pic">${pic}</div><figcaption><b>${k + 1}. ${esc(s.shotType)} · ${esc(s.movement)} · ${s.duration}s</b><p>${esc(s.description)}</p><small>${esc(s.characters.join(", "))}</small></figcaption></figure>`;
        })
        .join("");
      const lines = sc.dialogue.map((d) => `<p class="line"><b>${esc(d.character)}:</b> ${esc(d.line)}</p>`).join("");
      return `<section><h2>Scene ${i + 1}: ${esc(sc.title)}</h2><p class="meta">${esc(sc.location)} · ${esc(sc.emotion)}</p><p>${esc(sc.summary)}</p>${lines}<div class="grid">${shots}</div></section>`;
    })
    .join("");
  return `<!doctype html><meta charset="utf-8"><title>${esc(ep.title)} storyboard</title><style>
body{font:12px/1.45 system-ui,sans-serif;color:#111;margin:24px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:22px 0 2px}.meta,small{color:#666}.line{margin:2px 0}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:8px}figure{margin:0;border:1px solid #ccc;border-radius:6px;padding:6px;break-inside:avoid}
.pic{aspect-ratio:${/^\d+\/\d+$/.test(ratio) ? ratio : "16/9"};max-height:260px;width:100%;background:#eee;display:grid;place-items:center;color:#999;overflow:hidden}.pic img,.pic video{width:100%;height:100%;object-fit:cover}</style>
<h1>${esc(ep.title)}</h1><p class="meta">${esc(ep.logline)}</p>${scenes}
`;
}
