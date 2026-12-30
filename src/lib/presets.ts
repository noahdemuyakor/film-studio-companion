import type { CinemaSettings, ModelDef } from "./types";

const videoMap = {
  prompt: "prompt",
  negative_prompt: "negative_prompt",
  aspect_ratio: "aspect_ratio",
  duration: "duration",
  resolution: "resolution",
  seed: "seed",
  first_frame_url: "image_url",
  last_frame_url: "end_image_url",
  reference_urls: "reference_image_urls",
};

const imageMap = {
  prompt: "prompt",
  negative_prompt: "negative_prompt",
  aspect_ratio: "aspect_ratio",
  cfg_scale: "guidance_scale",
  seed: "seed",
  reference_urls: "image_urls",
};

function v(p: Partial<ModelDef> & Pick<ModelDef, "id" | "name" | "vendor">): ModelDef {
  return {
    kind: "video",
    provider: "fal",
    endpoint: "",
    method: "POST",
    capabilities: ["t2v", "i2v"],
    paramMap: { ...videoMap },
    staticParams: "{}",
    responsePath: "video.url",
    cost: 20,
    costPerSecond: 6,
    tier: "final",
    promptStyle: "prose",
    maxDuration: 10,
    enabled: true,
    builtin: true,
    blurb: "",
    ...p,
  };
}

function i(p: Partial<ModelDef> & Pick<ModelDef, "id" | "name" | "vendor">): ModelDef {
  return {
    kind: "image",
    provider: "fal",
    endpoint: "",
    method: "POST",
    capabilities: ["t2i", "i2i"],
    paramMap: { ...imageMap },
    staticParams: "{}",
    responsePath: "images.0.url",
    cost: 2,
    costPerSecond: 0,
    tier: "final",
    promptStyle: "prose",
    maxDuration: 0,
    enabled: true,
    builtin: true,
    blurb: "",
    ...p,
  };
}

/** Out-of-the-box adapters. Endpoints are editable templates: paste your provider's exact URL and key. */
export const PRESET_MODELS: ModelDef[] = [
  v({ id: "seedance-2-6", name: "Seedance 2.6", vendor: "ByteDance", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 30, resolutions: ["720p", "1080p", "4k"], cost: 208, costPerSecond: 42, blurb: "ByteDance's newest: stronger action and acting, with sound." }),
  v({ id: "seedance-2-6-flash", name: "Seedance 2.6 Flash", vendor: "ByteDance", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 30, resolutions: ["720p", "1080p"], cost: 60, costPerSecond: 12, blurb: "Faster, cheaper Seedance 2.6 for drafts." }),
  v({ id: "kling-4-5", name: "Kling 4.5 Preview", vendor: "Kling", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 45, resolutions: ["480p", "1080p"], cost: 195, costPerSecond: 39, blurb: "Up to 45 seconds in one take, with stereo sound." }),
  v({ id: "muse-video-2", name: "Muse Video 2", vendor: "Meta", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 30, resolutions: ["720p"], cost: 80, costPerSecond: 20, blurb: "Dialogue and sound effects from one start picture." }),
  v({ id: "flux-3-1", name: "FLUX 3.1", vendor: "Black Forest Labs", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 20, resolutions: ["720p", "1080p", "4k"], cost: 170, costPerSecond: 34, blurb: "Cinematic look with native sound." }),
  v({ id: "happywan-prime", name: "HappyWan Prime", vendor: "Alibaba", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 45, resolutions: ["1080p", "4k"], cost: 120, costPerSecond: 24, blurb: "HappyWan at up to 4K." }),
  v({ id: "magi-2", name: "MAGI-2", vendor: "Sand.ai", capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"], maxDuration: 30, resolutions: ["1080p"], cost: 64, costPerSecond: 16, blurb: "Cinematic 1080p with synchronized sound." }),
  v({
    id: "seedance-2-5",
    name: "Seedance 2.5",
    vendor: "ByteDance",
    endpoint: "https://fal.run/fal-ai/bytedance/seedance/v2.5/text-to-video",
    capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"],
    promptStyle: "timecoded",
    maxDuration: 30,
    cost: 30,
    costPerSecond: 8,
    blurb: "Multi-shot storytelling with native audio and tight character consistency.",
  }),
  v({
    id: "kling-3-0",
    name: "Kling 3.0",
    vendor: "Kuaishou",
    endpoint: "https://fal.run/fal-ai/kling-video/v3/pro/text-to-video",
    capabilities: ["t2v", "i2v", "first_last", "char_ref", "motion_transfer"],
    promptStyle: "tags",
    maxDuration: 15,
    cost: 25,
    costPerSecond: 7,
    blurb: "Photoreal motion with strong physics and start/end frame control.",
  }),
  v({
    id: "kling-4-0",
    name: "Kling 4.0",
    vendor: "Kuaishou",
    endpoint: "https://fal.run/fal-ai/kling-video/v4/pro/text-to-video",
    capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio", "motion_transfer"],
    promptStyle: "tags",
    maxDuration: 30,
    cost: 35,
    costPerSecond: 9,
    blurb: "Next generation motion complexity with synced sound.",
  }),
  v({
    id: "veo-3-1",
    name: "Veo 3.1",
    vendor: "Google",
    provider: "vertex",
    endpoint: "https://us-central1-aiplatform.googleapis.com/v1/projects/PROJECT/locations/us-central1/publishers/google/models/veo-3.1-generate:predictLongRunning",
    capabilities: ["t2v", "i2v", "first_last", "native_audio"],
    paramMap: { prompt: "instances.0.prompt", aspect_ratio: "parameters.aspectRatio", duration: "parameters.durationSeconds", seed: "parameters.seed", first_frame_url: "instances.0.image.gcsUri", last_frame_url: "instances.0.lastFrame.gcsUri" },
    responsePath: "response.videos.0.gcsUri",
    promptStyle: "prose",
    maxDuration: 8,
    cost: 40,
    costPerSecond: 10,
    blurb: "Cinematic prose prompts with dialogue, ambience and SFX cues.",
  }),
  v({
    id: "omni-flash",
    name: "Omni Flash",
    vendor: "Google",
    provider: "vertex",
    endpoint: "https://us-central1-aiplatform.googleapis.com/v1/projects/PROJECT/locations/us-central1/publishers/google/models/omni-flash:predict",
    capabilities: ["t2v", "i2v", "native_audio"],
    paramMap: { prompt: "instances.0.prompt", aspect_ratio: "parameters.aspectRatio", duration: "parameters.durationSeconds", seed: "parameters.seed" },
    responsePath: "predictions.0.videoUri",
    tier: "draft",
    cost: 8,
    costPerSecond: 2,
    maxDuration: 10,
    blurb: "Fast, cheap drafts for blocking and timing.",
  }),
  v({
    id: "happywan",
    name: "HappyWan",
    vendor: "Alibaba",
    capabilities: ["t2v", "i2v", "first_last", "char_ref", "native_audio"],
    maxDuration: 45,
    resolutions: ["480p", "720p", "1080p", "4k"],
    cost: 60,
    costPerSecond: 12,
    blurb: "Up to 45 seconds in one take, with sound.",
  }),
  v({
    id: "wan-2-7",
    name: "Wan 2.7",
    vendor: "Alibaba",
    endpoint: "https://fal.run/fal-ai/wan/v2.7/text-to-video",
    capabilities: ["t2v", "i2v", "first_last"],
    promptStyle: "prose",
    tier: "draft",
    cost: 10,
    costPerSecond: 3,
    blurb: "Open-weight workhorse, great for previs and drafts.",
  }),
  v({
    id: "minimax-h3",
    name: "MiniMax H3",
    vendor: "MiniMax",
    provider: "rest",
    endpoint: "https://api.minimax.io/v1/video_generation",
    paramMap: { prompt: "prompt", duration: "duration", resolution: "resolution", first_frame_url: "first_frame_image", last_frame_url: "last_frame_image" },
    responsePath: "file.download_url",
    capabilities: ["t2v", "i2v", "first_last", "char_ref"],
    promptStyle: "tags",
    cost: 22,
    costPerSecond: 6,
    blurb: "Expressive faces and fluid character acting.",
  }),
  i({ id: "gpt-image-2-6-sunburst", name: "GPT Image 2.6 Sunburst", vendor: "OpenAI", capabilities: ["t2i", "i2i", "char_ref"], cost: 5, blurb: "Best for text in the picture and repeated edits." }),
  i({ id: "gpt-image-2-6-flare", name: "GPT Image 2.6 Flare", vendor: "OpenAI", capabilities: ["t2i", "i2i", "char_ref"], cost: 3, blurb: "The fast GPT Image 2.6, for drafts." }),
  i({ id: "seedream-5-5", name: "Seedream 5.5", vendor: "ByteDance", capabilities: ["t2i", "i2i", "char_ref"], cost: 6, blurb: "Edits that stay consistent round after round." }),
  i({ id: "muse-image-2", name: "Muse Image 2", vendor: "Meta", capabilities: ["t2i", "i2i", "char_ref"], cost: 5, blurb: "Up to 10 reference pictures." }),
  i({ id: "flux-3-1-image", name: "FLUX 3.1", vendor: "Black Forest Labs", capabilities: ["t2i", "i2i", "char_ref"], cost: 4, blurb: "Multi-reference pictures and masked edits." }),
  i({ id: "kling-image-4-0", name: "Kling Image 4.0", vendor: "Kling", capabilities: ["t2i", "i2i", "char_ref"], cost: 4, blurb: "Kling's newest still-picture model." }),
  i({
    id: "nano-banana-3",
    name: "Nano Banana 3",
    vendor: "Google",
    capabilities: ["t2i", "i2i", "char_ref"],
    cost: 3,
    blurb: "Google's newest: precise edits and steadier characters.",
  }),
  i({
    id: "nano-banana-2-1",
    name: "Nano Banana 2.1",
    vendor: "Google",
    endpoint: "https://fal.run/fal-ai/nano-banana/v2.1",
    capabilities: ["t2i", "i2i", "char_ref"],
    tier: "draft",
    cost: 1,
    blurb: "Fast edits and consistent characters from references.",
  }),
  i({
    id: "nano-banana-pro",
    name: "Nano Banana Pro",
    vendor: "Google",
    endpoint: "https://fal.run/fal-ai/nano-banana-pro",
    capabilities: ["t2i", "i2i", "char_ref"],
    cost: 3,
    blurb: "High fidelity stills and character sheets.",
  }),
  i({
    id: "flux-1-pro",
    name: "Flux.1 Pro",
    vendor: "Black Forest Labs",
    endpoint: "https://fal.run/fal-ai/flux-pro",
    cost: 3,
    blurb: "Crisp photoreal frames with strong prompt adherence.",
  }),
  i({
    id: "flux-1-dev",
    name: "Flux.1 Dev",
    vendor: "Black Forest Labs",
    endpoint: "https://fal.run/fal-ai/flux/dev",
    tier: "draft",
    cost: 1,
    blurb: "Cheap iteration on composition and lighting.",
  }),
  i({
    id: "midjourney",
    name: "Midjourney (API bridge)",
    vendor: "Midjourney",
    provider: "rest",
    endpoint: "https://your-midjourney-bridge.example/v1/imagine",
    paramMap: { prompt: "prompt" },
    promptStyle: "mj",
    responsePath: "image_url",
    cost: 4,
    blurb: "Stylised key art through a bridge service you configure.",
  }),
  i({
    id: "ideogram",
    name: "Ideogram",
    vendor: "Ideogram",
    provider: "rest",
    endpoint: "https://api.ideogram.ai/generate",
    paramMap: { prompt: "image_request.prompt", aspect_ratio: "image_request.aspect_ratio", seed: "image_request.seed", negative_prompt: "image_request.negative_prompt" },
    responsePath: "data.0.url",
    cost: 3,
    blurb: "Posters and title cards with accurate typography.",
  }),
  i({
    id: "sdxl",
    name: "Stable Diffusion XL",
    vendor: "Stability",
    endpoint: "https://fal.run/fal-ai/fast-sdxl",
    promptStyle: "weighted",
    tier: "draft",
    cost: 1,
    blurb: "Weighted tokens and negative prompts for fine control.",
  }),
  {
    ...i({ id: "seed-voice", name: "Studio Voice 1.0", vendor: "Local", endpoint: "", capabilities: [] }),
    kind: "audio",
    paramMap: { prompt: "text" },
    responsePath: "audio.url",
    cost: 1,
    blurb: "Text to speech for dialogue tracks. Uses your browser voice when no endpoint is set.",
  },
];

export const CAMERAS = ["35mm Film", "8mm Vintage", "Modern Digital", "DV Camcorder", "Classic 16mm Film", "Modular 8K Digital"];
export const LENSES = ["Anamorphic", "Vintage Prime", "Clean Spherical", "Warm Cinema Prime", "Macro", "Fisheye"];
export const APERTURES = ["f/1.4", "f/2", "f/2.8", "f/4", "f/5.6", "f/8", "f/11"];
export const FOCALS = [14, 24, 35, 50, 85, 135];
export const MOVES = ["Dolly In", "Dolly Out", "Orbit", "Crane Up", "Crane Down", "Pan Left", "Pan Right", "Zoom In", "Zoom Out", "Handheld", "Static"];
export const LIGHTING = ["Golden Hour", "Overcast Soft", "Neon Night", "Low-Key Noir", "High-Key Studio", "Candlelight", "Moonlight Blue"];
export const GENRES = ["Drama", "Thriller", "Romance", "Action", "Horror", "Sci-Fi", "Comedy", "Documentary"];
export const ASPECTS = [
  { id: "9:16", label: "9:16", hint: "Vertical drama / social" },
  { id: "21:9", label: "21:9", hint: "Widescreen cinema" },
  { id: "16:9", label: "16:9", hint: "Standard" },
  { id: "1:1", label: "1:1", hint: "Square" },
];

export const DEFAULT_SETTINGS: CinemaSettings = {
  camera: "35mm Film",
  lens: "Anamorphic",
  focal: 35,
  aperture: "f/2",
  lighting: "Golden Hour",
  genre: "Drama",
  moves: [{ type: "Dolly In", amount: 50 }],
  tempo: 40,
  aspect: "16:9",
  duration: 5,
  resolution: "1080p",
  audio: true,
};

export function tempoLabel(t: number) {
  if (t < 20) return "Slow / Calm";
  if (t < 45) return "Measured";
  if (t < 70) return "Driving";
  if (t < 88) return "Urgent";
  return "Fast / Tense";
}

/** Acting direction: what a character feels, and how strongly it shows. */
export const EMOTIONS = ["Joy", "Sadness", "Anger", "Fear", "Surprise", "Disgust", "Love", "Calm"];
export const STRENGTHS = [
  { level: 1, name: "Subtle", phrase: "a subtle, held-back" },
  { level: 2, name: "Clear", phrase: "a clear, readable" },
  { level: 3, name: "Intense", phrase: "an intense, unmistakable" },
];
export type Acting = { emotion: string; level: number };
export function actingText(name: string, a?: Acting): string {
  if (!a?.emotion) return "";
  const s = STRENGTHS.find((x) => x.level === a.level) || STRENGTHS[1];
  return `${name} shows ${s.phrase} ${a.emotion.toLowerCase()} in face and body`;
}
/** Colour looks. The words go into the prompt; the swatches are only for choosing. */
export const PALETTES = [
  { name: "Teal and orange", swatch: ["#0f5e6b", "#e8833a"], words: "teal shadows with warm orange skin tones" },
  { name: "Warm film", swatch: ["#c98b4a", "#f2d9a6"], words: "warm film stock, amber highlights, soft creamy shadows" },
  { name: "Cool steel", swatch: ["#41586b", "#a9bccb"], words: "cool steel blues, desaturated, crisp whites" },
  { name: "Neon night", swatch: ["#ff2d95", "#19d3ff"], words: "magenta and cyan neon light against deep blacks" },
  { name: "Golden", swatch: ["#d99a1f", "#ffe08a"], words: "golden hour palette, honey yellows and long warm shadows" },
  { name: "Pastel", swatch: ["#f4b6c2", "#b5e2d8"], words: "soft pastel palette, pink, mint and cream, low contrast" },
  { name: "Black and white", swatch: ["#111111", "#eeeeee"], words: "black and white, rich tonal range, strong contrast" },
  { name: "Bleach bypass", swatch: ["#6b6f66", "#cfd2c4"], words: "bleach bypass, silvery, muted colour, hard contrast" },
  { name: "Forest", swatch: ["#24493a", "#9bb56f"], words: "deep forest greens and earth browns, gentle haze" },
  { name: "Flat 2D", swatch: ["#3d5afe", "#ffca28"], words: "bold flat 2D animation colours, clean shapes, no film grain" },
];
export const paletteText = (name?: string) => {
  const p = PALETTES.find((x) => x.name === name);
  return p ? `Colour grade: ${p.words}` : "";
};
