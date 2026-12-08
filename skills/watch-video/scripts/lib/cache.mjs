// Remembers which videos are already uploaded to Gemini (files live there for 48 h),
// so asking a second question about the same video is instant and costs no upload.
//
// Key for local files: absolute path + size + modified time (no hashing of big files).
// Key for URLs: the URL itself.

import fs from "node:fs";
import path from "node:path";
import { HOME_DIR, readJson, writePrivateJson } from "./config.mjs";

export const CACHE_PATH = path.join(HOME_DIR, "cache.json");
const SAFETY_MARGIN_MS = 30 * 60_000; // don't reuse a file that expires within 30 min

export function localKey(filePath) {
  const st = fs.statSync(filePath);
  return `file:${path.resolve(filePath).toLowerCase()}|${st.size}|${Math.round(st.mtimeMs)}`;
}

export function urlKey(url) {
  return `url:${url}`;
}

export class UploadCache {
  constructor(file = CACHE_PATH, now = () => Date.now()) {
    this.file = file;
    this.now = now;
    this.entries = readJson(file, {});
    this.prune();
  }

  prune() {
    for (const [k, v] of Object.entries(this.entries)) {
      if (!v?.expiresAt || Date.parse(v.expiresAt) - SAFETY_MARGIN_MS < this.now()) delete this.entries[k];
    }
  }

  get(key) {
    this.prune();
    return this.entries[key];
  }

  set(key, file) {
    this.entries[key] = {
      name: file.name,
      uri: file.uri,
      mimeType: file.mimeType,
      displayName: file.displayName,
      sizeBytes: file.sizeBytes,
      expiresAt: file.expirationTime || new Date(this.now() + 47 * 3600_000).toISOString(),
    };
    this.save();
  }

  delete(key) {
    delete this.entries[key];
    this.save();
  }

  all() {
    this.prune();
    return Object.entries(this.entries);
  }

  clear() {
    this.entries = {};
    this.save();
  }

  save() {
    writePrivateJson(this.file, this.entries);
  }
}
