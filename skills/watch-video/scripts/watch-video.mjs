#!/usr/bin/env node
// watch-video — let Gemini watch videos and report back in text, so Claude (or you) can
// work with what's actually in them. Zero dependencies, Node 18+.
// Run with --help for usage.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HELP, parseArgs } from "./lib/args.mjs";
import { localKey, UploadCache, urlKey } from "./lib/cache.mjs";
import { CONFIG_PATH, loadConfig, requireKey, runSetup } from "./lib/config.mjs";
import { API_BASE, ApiError, Gemini } from "./lib/gemini.mjs";
import { downloadVideo, extractFrames, hasTool, INSTALL_HINTS, probeDuration } from "./lib/media.mjs";
import { buildPrompt, langName, PRESETS } from "./lib/presets.mjs";
import { extractTimestamps, formatBytes, formatClock, isUrl, isYouTube, mimeFor, slug, UserError } from "./lib/util.mjs";

const VERSION = "1.0.0";
const LONG_VIDEO_SECONDS = 40 * 60;

let quiet = false;
const log = (msg) => { if (!quiet) process.stderr.write(`[watch-video] ${msg}\n`); };

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  quiet = !!opts.quiet;

  if (opts.help) return void console.log(HELP);
  if (opts.version) return void console.log(VERSION);
  if (opts.listPresets) return void listPresets();

  const config = loadConfig();
  if (opts.setup) {
    await runSetup({ validate: async (key) => { await new Gemini(key).listModels(); } });
    return void console.log("\nAll set. Try:  node watch-video.mjs <video> -P summary");
  }

  const gemini = new Gemini(requireKey(config), { log, debug: !!opts.debug || !!process.env.WATCH_VIDEO_DEBUG });
  const cache = new UploadCache();
  const model = opts.model || config.model;

  if (opts.doctor) return doctor(gemini, config, model, cache);
  if (opts.listCache) return listCache(cache);
  if (opts.purge) return purge(gemini, cache);

  if (!opts.sources.length) {
    console.log(HELP);
    throw new UserError("Tell me which video to watch (a file path or a link).");
  }
  if (opts.agentic && (opts.start !== undefined || opts.end !== undefined || opts.fps || opts.layers)) {
    log("Note: --agentic picks its own frames; --start/--end/--fps/--layers are ignored.");
  }

  const t0 = Date.now();
  const cleanup = [];
  const uploadedNow = [];
  try {
    // 1. Resolve every source to something Gemini can read.
    const videos = [];
    for (const src of opts.sources) {
      videos.push(await resolveSource(src, { gemini, cache, opts, cleanup, uploadedNow }));
    }

    const longest = Math.max(0, ...videos.map((v) => v.duration || 0));
    if (longest > LONG_VIDEO_SECONDS && !opts.agentic && opts.start === undefined) {
      log(`Tip: this video is ${formatClock(longest)} long. --agentic uses far fewer tokens on long videos.`);
    }

    // 2. Ask.
    const lang = langName(opts.lang || config.lang);
    const prompt = buildPrompt({ preset: opts.preset || "full", prompt: opts.prompt, lang, labels: videos.map((v) => v.label) });
    log(`Asking ${model}${opts.agentic ? " (agentic)" : ""}${opts.preset ? ` · preset ${opts.preset}` : ""}...`);
    const result = await gemini.ask(videos, {
      model, prompt, api: opts.api, agentic: opts.agentic,
      start: opts.start, end: opts.end, fps: opts.fps, layers: opts.layers,
    });

    // 3. Optional: grab frames so Claude can look at key moments with its own eyes.
    const frames = opts.frames ? await grabFrames(videos, result.text, opts, cleanup) : [];

    // 4. Output.
    const elapsed = (Date.now() - t0) / 1000;
    const report = { version: VERSION, model, preset: opts.preset || "full", lang, api: result.api,
      sources: videos.map(({ label, uri, cached, duration }) => ({ label, uri, cached, duration })),
      answer: result.text, usage: result.usage, frames, seconds: Math.round(elapsed) };

    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(result.text);
      if (frames.length) {
        console.log(`\n---\nFrames saved (open them to see these moments yourself):`);
        for (const f of frames) console.log(`- ${f.clock}  ${f.path}`);
      }
    }
    if (opts.out) {
      fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
      fs.writeFileSync(opts.out, toMarkdown(report), "utf8");
      log(`Saved to ${opts.out}`);
    }
    log(summaryLine(report));
  } finally {
    if (opts.noCache) {
      for (const { name, key } of uploadedNow) {
        try { await gemini.deleteFile(name); cache.delete(key); log("Deleted the upload from Gemini."); }
        catch (e) { log(`Could not delete ${name} (Gemini removes it after 48 h anyway): ${e.message}`); }
      }
    }
    for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- sources ----------

async function resolveSource(src, { gemini, cache, opts, cleanup, uploadedNow }) {
  // Already a Gemini file URI
  if (src.startsWith(`${API_BASE}/`) && src.includes("/files/")) {
    return { label: src.split("/").pop(), uri: src, mimeType: opts.mime || "video/mp4", cached: true };
  }
  // YouTube: Gemini watches it directly, no upload.
  if (isYouTube(src)) {
    log(`YouTube link: Gemini watches it directly (must be public).`);
    return { label: src, uri: src, youtube: true, source: src };
  }
  // Any other link: download first (or reuse a recent upload of the same URL).
  if (isUrl(src)) {
    const key = urlKey(src);
    const hit = await reuse(gemini, cache, key);
    if (hit && !opts.frames) return { label: src, uri: hit.uri, mimeType: hit.mimeType, cached: true, source: src };
    const dl = await downloadVideo(src, log);
    cleanup.push(dl.dir);
    const v = hit
      ? { label: src, uri: hit.uri, mimeType: hit.mimeType, cached: true }
      : await uploadLocal(dl.path, { gemini, cache, key, opts, uploadedNow, label: src });
    return { ...v, localPath: dl.path, duration: probeDuration(dl.path), source: src };
  }
  // Local file
  const file = path.resolve(src.replace(/^~(?=$|[\\/])/, os.homedir()));
  if (!fs.existsSync(file)) throw new UserError(`File not found: ${file}`);
  if (fs.statSync(file).isDirectory()) throw new UserError(`${file} is a folder. Pass a video file.`);
  const key = localKey(file);
  const duration = probeDuration(file);
  const hit = await reuse(gemini, cache, key);
  if (hit) {
    log(`Using the copy uploaded earlier (no re-upload): ${path.basename(file)}`);
    return { label: path.basename(file), uri: hit.uri, mimeType: hit.mimeType, cached: true, localPath: file, duration };
  }
  const v = await uploadLocal(file, { gemini, cache, key, opts, uploadedNow, label: path.basename(file) });
  return { ...v, localPath: file, duration };
}

async function reuse(gemini, cache, key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  try {
    const f = await gemini.getFile(hit.name);
    if (f.state === "ACTIVE") return hit;
  } catch { /* expired or deleted */ }
  cache.delete(key);
  return undefined;
}

async function uploadLocal(file, { gemini, cache, key, opts, uploadedNow, label }) {
  const mimeType = opts.mime || mimeFor(file);
  if (!mimeType) throw new UserError(`Unknown video type "${path.extname(file)}". Pass --mime video/mp4 (or the right type).`);
  const size = fs.statSync(file).size;
  if (size > 2 * 1024 ** 3) log(`Heads up: ${formatBytes(size)} is over the 2 GB free-tier limit (paid tier allows 20 GB).`);
  const uploaded = await gemini.upload(file, mimeType);
  cache.set(key, uploaded);
  uploadedNow.push({ name: uploaded.name, key });
  return { label, uri: uploaded.uri, mimeType: uploaded.mimeType, cached: false };
}

// ---------- frames ----------

async function grabFrames(videos, answer, opts, cleanup) {
  if (videos.length > 1) { log("--frames works with a single video; skipping."); return []; }
  if (!hasTool("ffmpeg")) { log(`--frames needs ffmpeg (not found). ${INSTALL_HINTS.ffmpeg}`); return []; }
  const v = videos[0];
  if (!v.localPath && (v.youtube || v.source)) {
    if (!hasTool("yt-dlp")) { log(`--frames on web videos needs yt-dlp to get a local copy. ${INSTALL_HINTS["yt-dlp"]}`); return []; }
    const dl = await downloadVideo(v.source, log);
    cleanup.push(dl.dir);
    v.localPath = dl.path;
    v.duration = probeDuration(dl.path);
  }
  if (!v.localPath) { log("--frames needs a local copy of the video; skipping."); return []; }

  const seconds = opts.frames === "auto"
    ? extractTimestamps(answer, { max: opts.maxFrames, maxSeconds: v.duration ?? Infinity })
    : opts.frames;
  if (!seconds.length) { log("No timestamps found in the answer, so no frames were saved."); return []; }
  const dir = opts.framesDir || path.join(os.tmpdir(), "watch-video-frames", `${slug(v.label)}-${Date.now().toString(36)}`);
  const frames = extractFrames(v.localPath, seconds, dir);
  log(`Saved ${frames.length} frame(s) to ${dir}`);
  return frames;
}

// ---------- commands ----------

function listPresets() {
  console.log("Presets (use with -P NAME, optionally plus -p for extra focus):\n");
  for (const [name, p] of Object.entries(PRESETS)) console.log(`  ${name.padEnd(11)} ${p.description}`);
}

async function doctor(gemini, config, model, cache) {
  const ok = (b) => (b ? "OK " : "-- ");
  const node = process.versions.node;
  console.log(`watch-video ${VERSION}\n`);
  console.log(`${ok(Number(node.split(".")[0]) >= 18)} Node ${node}`);
  console.log(`OK  API key from ${config.keySource}`);
  let models = [];
  try {
    models = await gemini.listModels();
    console.log(`OK  Key works (${models.filter((m) => m.startsWith("gemini")).length} Gemini models)`);
  } catch (e) {
    console.log(`ERR Key rejected: ${e.message}`);
  }
  const hasModel = models.includes(model);
  console.log(`${ok(hasModel)} Model ${model}${hasModel ? "" : " — not available for this key"}`);
  if (!hasModel && models.length) {
    const video = models.filter((m) => /^gemini-(\d|omni)/.test(m) && !/tts|image|embedding|live|robotics|transcribe|banana/.test(m));
    console.log(`    Try one of: ${video.slice(-8).join(", ")}`);
  }
  console.log(`OK  Answer language: ${langName(config.lang)}`);
  for (const t of ["ffmpeg", "ffprobe", "yt-dlp"]) {
    const v = hasTool(t);
    console.log(`${ok(v)} ${t}${v ? "" : ` (optional) — ${INSTALL_HINTS[t === "ffprobe" ? "ffmpeg" : t]}`}`);
  }
  console.log(`OK  ${cache.all().length} video(s) cached on Gemini`);
  console.log(`\nConfig: ${CONFIG_PATH}`);
}

function listCache(cache) {
  const entries = cache.all();
  if (!entries.length) return void console.log("No videos cached on Gemini right now.");
  for (const [key, e] of entries) {
    const label = key.replace(/^file:/, "").replace(/\|.*$/, "").replace(/^url:/, "");
    const hours = Math.max(0, (Date.parse(e.expiresAt) - Date.now()) / 3600_000).toFixed(0);
    console.log(`${label}\n    ${e.uri}  (${e.mimeType}, expires in ~${hours} h)`);
  }
}

async function purge(gemini, cache) {
  const entries = cache.all();
  let n = 0;
  for (const [, e] of entries) {
    try { await gemini.deleteFile(e.name); n++; } catch (err) { if (err.status !== 404 && err.status !== 403) log(`${e.name}: ${err.message}`); }
  }
  cache.clear();
  console.log(`Deleted ${n} upload(s) from Gemini and cleared the local cache.`);
}

// ---------- formatting ----------

function summaryLine(r) {
  const u = r.usage;
  const tokens = u
    ? ` · ${(u.input ?? 0).toLocaleString("en")} in + ${((u.output ?? 0) + (u.thoughts ?? 0)).toLocaleString("en")} out${u.toolUse ? ` + ${u.toolUse.toLocaleString("en")} tool` : ""} tokens`
    : "";
  return `Done in ${r.seconds}s · ${r.model}${tokens}`;
}

function toMarkdown(r) {
  const lines = [
    `# Video analysis`,
    "",
    ...r.sources.map((s) => `- **Video:** ${s.label}${s.duration ? ` (${formatClock(s.duration)})` : ""}`),
    `- **Model:** ${r.model} · **Preset:** ${r.preset} · **Date:** ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
    "",
    "---",
    "",
    r.answer,
  ];
  if (r.frames.length) {
    lines.push("", "## Frames", "");
    for (const f of r.frames) lines.push(`- ${f.clock}: ![${f.clock}](${f.path.replaceAll("\\", "/")})`);
  }
  return lines.join("\n") + "\n";
}

main().catch((e) => {
  const isUser = e instanceof UserError;
  const hint = e instanceof ApiError ? apiHint(e) : "";
  process.stderr.write(`\nERROR: ${e.message}${hint ? `\n${hint}` : ""}\n`);
  process.exit(isUser ? 1 : 2);
});

function apiHint(e) {
  if (e.status === 400 && /API key/i.test(e.message)) return "Your API key was rejected. Run --setup again.";
  if (e.status === 404 && /model/i.test(e.message)) return "That model isn't available for your key. Run --doctor to see which ones are.";
  if (e.status === 429) return "Rate limit or quota reached. Wait a bit, use a lighter model (-m), or try --agentic.";
  if (e.status === 403) return "Access denied. For YouTube, the video must be public. For files, they expire after 48 h.";
  return "";
}
