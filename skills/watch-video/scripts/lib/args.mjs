import fs from "node:fs";
import { parseTime, UserError } from "./util.mjs";

export const LAYERS = ["frames", "audio", "transcript"];

const FLAGS = {
  // flag: [key, takesValue]
  "-p": ["prompt", true], "--prompt": ["prompt", true],
  "--prompt-file": ["promptFile", true],
  "-P": ["preset", true], "--preset": ["preset", true],
  "-m": ["model", true], "--model": ["model", true],
  "-l": ["lang", true], "--lang": ["lang", true],
  "--start": ["start", true], "--end": ["end", true],
  "--fps": ["fps", true],
  "--layers": ["layers", true],
  "--agentic": ["agentic", false],
  "--frames": ["frames", true],
  "--max-frames": ["maxFrames", true],
  "--frames-dir": ["framesDir", true],
  "--mime": ["mime", true],
  "--no-cache": ["noCache", false],
  "--api": ["api", true],
  "-o": ["out", true], "--out": ["out", true],
  "--json": ["json", false],
  "-q": ["quiet", false], "--quiet": ["quiet", false],
  "--debug": ["debug", false],
  // commands
  "--setup": ["setup", false],
  "--doctor": ["doctor", false], "--check": ["doctor", false],
  "--purge": ["purge", false],
  "--cache": ["listCache", false],
  "--list-presets": ["listPresets", false], "--presets": ["listPresets", false],
  "-v": ["version", false], "--version": ["version", false],
  "-h": ["help", false], "--help": ["help", false],
};

export function parseArgs(argv) {
  const o = { sources: [], api: "auto", maxFrames: 8 };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline;
    if (a.startsWith("--") && a.includes("=")) [a, inline] = [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)];
    const spec = FLAGS[a];
    if (!spec) {
      if (a.startsWith("-") && a.length > 1 && !/^-\d/.test(a)) throw new UserError(`Unknown option ${a}. See --help.`);
      o.sources.push(a);
      continue;
    }
    const [key, takesValue] = spec;
    if (!takesValue) { o[key] = true; continue; }
    const v = inline ?? argv[++i];
    if (v === undefined) throw new UserError(`Missing value for ${a}.`);
    o[key] = v;
  }

  if (o.promptFile) o.prompt = fs.readFileSync(o.promptFile, "utf8");
  if (o.start !== undefined) o.start = parseTime(o.start);
  if (o.end !== undefined) o.end = parseTime(o.end);
  if (o.start !== undefined && o.end !== undefined && o.end <= o.start) throw new UserError("--end must be after --start.");
  if (o.fps !== undefined) {
    o.fps = Number(o.fps);
    if (!(o.fps > 0 && o.fps <= 24)) throw new UserError("--fps must be greater than 0 and at most 24.");
  }
  if (o.layers !== undefined) {
    o.layers = String(o.layers).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const bad = o.layers.filter((l) => !LAYERS.includes(l));
    if (bad.length || !o.layers.length) throw new UserError(`--layers takes a comma list of: ${LAYERS.join(", ")}.`);
  }
  if (o.frames !== undefined && o.frames !== "auto") {
    o.frames = String(o.frames).split(",").map((t) => parseTime(t.trim()));
  }
  o.maxFrames = Number(o.maxFrames);
  if (!(o.maxFrames >= 1 && o.maxFrames <= 30)) throw new UserError("--max-frames must be between 1 and 30.");
  if (!["auto", "interactions", "generate"].includes(o.api)) throw new UserError("--api must be auto, interactions or generate.");
  if (o.sources.length > 10) throw new UserError("Gemini accepts up to 10 videos per request.");
  return o;
}

export const HELP = `watch-video — let Gemini watch videos for you (and for Claude).

USAGE
  watch-video <video> [<video> ...] [options]

  <video> can be a local file, a public YouTube link, any web video link (Instagram,
  TikTok, X, Vimeo, Loom... needs yt-dlp) or a Gemini file URI. Up to 10 at once.

WHAT TO ASK
  -p, --prompt "text"      Your question. Without it you get a full report.
  -P, --preset NAME        A ready-made analysis (see --list-presets): full, summary,
                           transcript, chapters, steps, ux, bugs, meeting, social, describe
  --prompt-file FILE       Read the prompt from a file
  -l, --lang CODE          Answer language: es, en, pt... (default: from setup)

WHAT TO WATCH
  --start T  --end T       Only a segment. T = seconds, MM:SS or HH:MM:SS
  --fps N                  Frames per second to sample (default 1, max 24)
  --layers LIST            frames,audio,transcript — e.g. "frames" to skip audio (cheaper)
  --agentic                Agentic mode: Gemini seeks through the video itself. Far fewer
                           tokens on long videos. Ignores --start/--end/--fps/--layers.

FRAMES FOR CLAUDE (needs ffmpeg)
  --frames auto            Save a JPG at each timestamp mentioned in the answer
  --frames 0:12,1:30       Save JPGs at these exact moments
  --max-frames N           Limit for --frames auto (default 8)
  --frames-dir DIR         Where to save them (default: system temp folder)

OUTPUT
  -o, --out FILE.md        Also save the answer as Markdown
  --json                   Print a JSON object (answer, usage, frames, sources)
  -q, --quiet              No progress messages

OTHER
  -m, --model ID           Gemini model (default: from setup, or gemini-4-hydrogen)
  --no-cache               Delete the upload from Gemini when done (default: reuse for 48 h)
  --mime TYPE              Force the MIME type of a local file
  --api auto|interactions|generate

COMMANDS
  --setup                  Save your API key, language and model
  --doctor                 Check key, model, ffmpeg, yt-dlp and cache
  --list-presets           Show the analysis presets
  --cache                  List videos currently uploaded to Gemini
  --purge                  Delete every cached upload from Gemini now

EXAMPLES
  watch-video demo.mp4
  watch-video demo.mp4 -p "At what minute does the price appear?"
  watch-video https://youtu.be/XXXX -P chapters
  watch-video recording.mp4 -P ux --frames auto
  watch-video before.mp4 after.mp4 -p "What changed between the two versions?"
  watch-video class.mp4 --agentic -P summary
`;
