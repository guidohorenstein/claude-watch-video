// Optional superpowers that use local tools when they are installed:
//   - ffmpeg / ffprobe: grab still frames at given timestamps (so Claude can look at them
//     itself) and read a video's duration.
//   - yt-dlp: download videos from Instagram, TikTok, X, Vimeo, Loom, etc.
// Everything degrades gracefully when a tool is missing.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { formatClock, mimeFor, slug, UserError } from "./util.mjs";

const toolCache = new Map();

export function hasTool(name) {
  if (toolCache.has(name)) return toolCache.get(name);
  const bin = toolPath(name);
  const r = spawnSync(bin, [name === "yt-dlp" ? "--version" : "-version"], { encoding: "utf8", windowsHide: true });
  const ok = r.status === 0;
  const version = ok ? (r.stdout || "").split("\n")[0].trim() : undefined;
  toolCache.set(name, ok ? version || "installed" : false);
  return toolCache.get(name);
}

function toolPath(name) {
  const env = { ffmpeg: "FFMPEG_PATH", ffprobe: "FFPROBE_PATH", "yt-dlp": "YTDLP_PATH" }[name];
  return process.env[env] || name;
}

export const INSTALL_HINTS = {
  ffmpeg: "Windows: winget install Gyan.FFmpeg   ·   macOS: brew install ffmpeg   ·   Linux: sudo apt install ffmpeg",
  "yt-dlp": "Windows: winget install yt-dlp.yt-dlp   ·   macOS: brew install yt-dlp   ·   any: pip install -U yt-dlp",
};

export function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `watch-video-${prefix}-`));
}

/** Duration in seconds, or undefined if ffprobe isn't available. */
export function probeDuration(filePath) {
  if (!hasTool("ffprobe")) return undefined;
  const r = spawnSync(toolPath("ffprobe"), [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", filePath,
  ], { encoding: "utf8", windowsHide: true });
  const d = Number.parseFloat(r.stdout);
  return Number.isFinite(d) ? d : undefined;
}

/** Downloads any web video. Uses yt-dlp when available, else a plain HTTP download for direct links. */
export async function downloadVideo(url, log) {
  const dir = tempDir("dl");
  if (hasTool("yt-dlp")) {
    log(`Downloading with yt-dlp: ${url}`);
    const format = hasTool("ffmpeg")
      ? "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*[height<=1080]+ba/b"
      : "b[ext=mp4]/b";
    const r = spawnSync(toolPath("yt-dlp"), [
      url, "-f", format, "--merge-output-format", "mp4", "--no-playlist", "--restrict-filenames",
      "-o", path.join(dir, "%(title).70B-%(id)s.%(ext)s"),
      "--print", "after_move:filepath", "--quiet", "--no-warnings", "--no-progress",
    ], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 24 });
    const file = (r.stdout || "").trim().split(/\r?\n/).pop();
    if (r.status !== 0 || !file || !fs.existsSync(file)) {
      throw new UserError(`yt-dlp could not download ${url}:\n${(r.stderr || "").trim().slice(0, 600)}`);
    }
    return { path: file, dir };
  }

  const res = await fetch(url, { redirect: "follow" });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !(type.startsWith("video/") || mimeFor(new URL(url).pathname))) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new UserError(
      `${url} is not a direct video file, so it needs yt-dlp to download (Instagram, TikTok, X, Vimeo, Loom...).\n` +
      `Install it: ${INSTALL_HINTS["yt-dlp"]}`
    );
  }
  const ext = mimeFor(new URL(url).pathname) ? path.extname(new URL(url).pathname) : `.${type.split("/")[1].split(";")[0]}`;
  const file = path.join(dir, `${slug(path.basename(new URL(url).pathname, ext))}${ext}`);
  log(`Downloading ${url}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
  return { path: file, dir };
}

/**
 * Saves one JPG per timestamp. Returns [{ seconds, clock, path }].
 * Frames are scaled to max 1280px wide: sharp enough to read UI text, small enough for Claude.
 */
export function extractFrames(filePath, seconds, outDir) {
  if (!hasTool("ffmpeg")) throw new UserError(`Extracting frames needs ffmpeg. Install it: ${INSTALL_HINTS.ffmpeg}`);
  fs.mkdirSync(outDir, { recursive: true });
  const frames = [];
  for (const s of seconds) {
    const clock = formatClock(s);
    const out = path.join(outDir, `frame_${clock.replaceAll(":", "-")}.jpg`);
    const r = spawnSync(toolPath("ffmpeg"), [
      "-hide_banner", "-loglevel", "error", "-ss", String(s), "-i", filePath,
      "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "3", "-y", out,
    ], { encoding: "utf8", windowsHide: true });
    if (r.status === 0 && fs.existsSync(out)) frames.push({ seconds: s, clock, path: out });
  }
  return frames;
}
