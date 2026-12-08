// Small pure helpers. Everything here is unit-tested (tests/util.test.mjs).

import path from "node:path";

export const MIME_BY_EXT = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mpeg": "video/mpeg", ".mpg": "video/mpg",
  ".mov": "video/mov", ".avi": "video/avi", ".flv": "video/x-flv", ".webm": "video/webm",
  ".wmv": "video/wmv", ".3gp": "video/3gpp", ".3gpp": "video/3gpp", ".mkv": "video/webm",
};

export function mimeFor(filePath) {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()];
}

export class UserError extends Error {}

/** "90", "90s", "1:30", "01:02:03", "1m30s" -> seconds (number) */
export function parseTime(value) {
  if (value == null || value === "") return undefined;
  const v = String(value).trim().toLowerCase();
  if (/^\d+(\.\d+)?s?$/.test(v)) return Number(v.replace(/s$/, ""));
  const hms = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/);
  if (hms && v !== "" && (hms[1] || hms[2] || hms[3])) {
    return Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0);
  }
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(v)) {
    return v.split(":").map(Number).reduce((acc, n) => acc * 60 + n, 0);
  }
  throw new UserError(`Invalid time "${value}". Use seconds (90), MM:SS (1:30) or HH:MM:SS.`);
}

/** seconds -> "90s" (Gemini offset format) */
export function toOffset(seconds) {
  return seconds === undefined ? undefined : `${Number(seconds.toFixed(3))}s`;
}

/** seconds -> "MM:SS" or "H:MM:SS" */
export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export function isYouTube(s) {
  return /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com\/(watch|shorts|live)|youtu\.be\/)/i.test(s);
}

export function isUrl(s) {
  return /^https?:\/\//i.test(s);
}

/**
 * Finds timestamps like 00:12, 1:05, 01:02:03 or [00:12] in text.
 * Returns unique seconds, sorted, ignoring ones past maxSeconds.
 */
export function extractTimestamps(text, { max = 8, maxSeconds = Infinity } = {}) {
  const found = new Set();
  const re = /(?<![\d:])(\d{1,2}:\d{2}(?::\d{2})?)(?![\d:])/g;
  for (const m of text.matchAll(re)) {
    const parts = m[1].split(":").map(Number);
    if (parts.slice(1).some((n) => n >= 60)) continue;
    const secs = parts.reduce((acc, n) => acc * 60 + n, 0);
    if (secs <= maxSeconds) found.add(secs);
  }
  const all = [...found].sort((a, b) => a - b);
  if (all.length <= max) return all;
  // Spread picks evenly across the video instead of taking the first N.
  const step = (all.length - 1) / (max - 1);
  return [...new Set(Array.from({ length: max }, (_, i) => all[Math.round(i * step)]))];
}

/** Pulls every human-readable text out of an API response, skipping "thought" parts. */
export function collectText(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { node.forEach((n) => collectText(n, out)); return out; }
  if (node.thought === true || node.type === "thought" || node.type === "thinking") return out;
  if (typeof node.text === "string") out.push(node.text);
  for (const [k, v] of Object.entries(node)) {
    if (k !== "text" && v && typeof v === "object") collectText(v, out);
  }
  return out;
}

/** Normalizes token usage from either the Interactions API or generateContent. */
export function readUsage(data) {
  const u = data?.usage || data?.usageMetadata || data?.usage_metadata;
  if (!u || typeof u !== "object") return undefined;
  const pick = (...keys) => {
    for (const k of keys) if (typeof u[k] === "number") return u[k];
    return undefined;
  };
  const input = pick("total_input_tokens", "input_tokens", "promptTokenCount", "prompt_token_count");
  const output = pick("total_output_tokens", "output_tokens", "candidatesTokenCount", "candidates_token_count");
  const thoughts = pick("total_thought_tokens", "thought_tokens", "thoughtsTokenCount");
  const toolUse = pick("total_tool_use_tokens", "toolUsePromptTokenCount");
  const total = pick("total_tokens", "totalTokenCount", "total_token_count")
    ?? ((input ?? 0) + (output ?? 0) + (thoughts ?? 0) + (toolUse ?? 0) || undefined);
  if (input === undefined && output === undefined && total === undefined) return undefined;
  return { input, output, thoughts, toolUse, total };
}

export function slug(s) {
  return String(s)
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "video";
}
