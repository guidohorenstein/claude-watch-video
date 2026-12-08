// Minimal Gemini client: Files API (resumable upload), Interactions API (background
// requests + polling, so long videos never hit an HTTP timeout) and a generateContent
// fallback. No SDK, no dependencies.

import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { collectText, formatBytes, readUsage } from "./util.mjs";

export const API_BASE = process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com";
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function videoLabel(v, i) {
  return `Video ${i + 1}${v.label ? ` ("${v.label}")` : ""} starts here:`;
}

export class ApiError extends Error {
  constructor(status, message, body) {
    super(`${status} ${message}`);
    this.status = status;
    this.body = body;
  }
}

export class Gemini {
  constructor(apiKey, { log = () => {}, debug = false } = {}) {
    this.key = apiKey;
    this.log = log;
    this.debug = debug;
  }

  async request(method, url, { json, retries = 3 } = {}) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: { "x-goog-api-key": this.key, ...(json ? { "Content-Type": "application/json" } : {}) },
          body: json ? JSON.stringify(json) : undefined,
        });
      } catch (e) {
        if (attempt < retries) { await this.backoff(attempt, `network error (${e.cause?.code || e.message})`); continue; }
        throw new ApiError(0, `Network error: ${e.cause?.code || e.message}`);
      }
      const text = await res.text();
      let data;
      try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
      if (this.debug) process.stderr.write(`[debug] ${method} ${url.replace(API_BASE, "")} -> ${res.status}\n${text.slice(0, 4000)}\n`);
      if (res.ok) return data;
      const message = data?.error?.message || text.slice(0, 400) || res.statusText;
      if (RETRYABLE.has(res.status) && attempt < retries && !/quota|billing/i.test(message)) {
        await this.backoff(attempt, `${res.status}`);
        continue;
      }
      throw new ApiError(res.status, message, data);
    }
  }

  async backoff(attempt, why) {
    const ms = [2000, 5000, 12000][attempt] ?? 15000;
    this.log(`Gemini busy (${why}), retrying in ${ms / 1000}s...`);
    await sleep(ms);
  }

  // ---------- models ----------

  async listModels() {
    const data = await this.request("GET", `${API_BASE}/v1beta/models?pageSize=1000`);
    return (data.models || []).map((m) => m.name.replace(/^models\//, ""));
  }

  // ---------- files ----------

  async upload(filePath, mimeType) {
    const size = fs.statSync(filePath).size;
    const name = path.basename(filePath);
    this.log(`Uploading ${name} (${formatBytes(size)})...`);

    const start = await fetch(`${API_BASE}/upload/v1beta/files`, {
      method: "POST",
      headers: {
        "x-goog-api-key": this.key,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(size),
        "X-Goog-Upload-Header-Content-Type": mimeType,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: name } }),
    });
    if (!start.ok) throw new ApiError(start.status, `Could not start upload: ${(await start.text()).slice(0, 400)}`);
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!uploadUrl) throw new ApiError(500, "Gemini did not return an upload URL.");

    const body = await this.#streamUpload(uploadUrl, filePath, size);
    const file = JSON.parse(body).file;
    return this.waitUntilActive({ ...file, mimeType: file.mimeType || mimeType });
  }

  #streamUpload(uploadUrl, filePath, size) {
    return new Promise((resolve, reject) => {
      const url = new URL(uploadUrl);
      const req = (url.protocol === "http:" ? http : https).request(url, {
        method: "POST",
        headers: {
          "Content-Length": size,
          "X-Goog-Upload-Offset": "0",
          "X-Goog-Upload-Command": "upload, finalize",
        },
      }, (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (data += c));
        res.on("end", () => (res.statusCode < 300 ? resolve(data) : reject(new ApiError(res.statusCode, `Upload failed: ${data.slice(0, 400)}`))));
      });
      req.on("error", (e) => reject(new ApiError(0, `Upload failed: ${e.message}`)));

      let sent = 0;
      let nextMark = 25;
      const t0 = Date.now();
      const stream = fs.createReadStream(filePath, { highWaterMark: 1 << 20 });
      stream.on("data", (chunk) => {
        sent += chunk.length;
        const pct = Math.floor((sent / size) * 100);
        // Progress only matters for big files; small ones are done in a blink.
        if (size > 50 * 1024 * 1024 && pct >= nextMark && pct < 100) {
          this.log(`  uploading... ${pct}% (${Math.round((Date.now() - t0) / 1000)}s)`);
          nextMark = (Math.floor(pct / 25) + 1) * 25;
        }
      });
      stream.on("error", reject);
      stream.pipe(req);
    });
  }

  async getFile(name) {
    return this.request("GET", `${API_BASE}/v1beta/${name}`);
  }

  async waitUntilActive(file) {
    let f = file;
    const t0 = Date.now();
    while (!f.state || f.state === "PROCESSING" || f.state === "STATE_UNSPECIFIED") {
      if (Date.now() - t0 > 45 * 60_000) throw new ApiError(504, "Gemini took more than 45 min to process the video.");
      this.log(`Gemini is processing the video... ${Math.round((Date.now() - t0) / 1000)}s`);
      await sleep(Math.min(10_000, 3000 + (Date.now() - t0) / 20));
      f = await this.getFile(f.name);
    }
    if (f.state !== "ACTIVE") throw new ApiError(422, `Video ended in state ${f.state}: ${JSON.stringify(f.error || {})}`);
    return f;
  }

  async deleteFile(name) {
    return this.request("DELETE", `${API_BASE}/v1beta/${name}`, { retries: 1 });
  }

  // ---------- asking ----------

  /**
   * videos: [{ uri, mimeType }]
   * opts: { model, prompt, start, end, fps, layers, agentic, api }
   * returns { text, usage, api, id }
   */
  async ask(videos, opts) {
    if (opts.api === "generate") return this.#generateContent(videos, opts);
    try {
      return await this.#interactions(videos, opts);
    } catch (e) {
      if (opts.api === "interactions" || e.status !== 404 || /model/i.test(e.message)) throw e;
      this.log("Interactions API not available here; falling back to generateContent.");
      return this.#generateContent(videos, opts);
    }
  }

  async #interactions(videos, opts) {
    // With several videos, a text label goes right before each one so the model can tell
    // them apart (without it, it tends to blend them into one).
    const multi = videos.length > 1;
    const input = videos.flatMap((v, i) => {
      const part = { type: "video", uri: v.uri };
      if (v.mimeType) part.mime_type = v.mimeType;
      if (opts.agentic) {
        part.processing = "agentic";
      } else {
        const p = {};
        if (opts.start !== undefined) p.start_offset = `${opts.start}s`;
        if (opts.end !== undefined) p.end_offset = `${opts.end}s`;
        if (opts.fps !== undefined) p.fps = opts.fps;
        if (opts.layers?.length) p.content_layers = opts.layers;
        if (Object.keys(p).length) part.processing = { type: "static", ...p };
      }
      return multi ? [{ type: "text", text: videoLabel(v, i) }, part] : [part];
    });
    input.push({ type: "text", text: opts.prompt });

    let data = await this.request("POST", `${API_BASE}/v1beta/interactions`, {
      json: { model: opts.model, background: true, input },
    });
    const t0 = Date.now();
    let lastLog = 0;
    while (data.status === "in_progress" || data.status === "queued") {
      const elapsed = Date.now() - t0;
      if (elapsed > 60 * 60_000) throw new ApiError(504, `Gemini did not finish within 60 min (interaction ${data.id}).`);
      if (elapsed - lastLog >= 15_000) { this.log(`Gemini is watching... ${Math.round(elapsed / 1000)}s`); lastLog = elapsed; }
      await sleep(elapsed < 20_000 ? 2000 : 5000);
      data = await this.request("GET", `${API_BASE}/v1beta/interactions/${data.id}`);
    }
    if (data.status && data.status !== "completed") {
      throw new ApiError(500, `Interaction ${data.status}: ${JSON.stringify(data.error || data.status_details || {}).slice(0, 400)}`);
    }
    const outputs = (data.steps || []).filter((s) => s.type === "model_output");
    const text = collectText(outputs.length ? outputs : data.outputs ?? data).join("\n").trim();
    if (!text) throw new ApiError(500, `Empty answer from Gemini: ${JSON.stringify(data).slice(0, 600)}`);
    return { text, usage: readUsage(data), api: "interactions", id: data.id };
  }

  async #generateContent(videos, opts) {
    if (opts.agentic || opts.layers?.length) this.log("Note: --agentic and --layers need the Interactions API; ignoring them.");
    const multi = videos.length > 1;
    const parts = videos.flatMap((v, i) => {
      const part = { file_data: { file_uri: v.uri, ...(v.mimeType ? { mime_type: v.mimeType } : {}) } };
      const meta = {};
      if (opts.start !== undefined) meta.start_offset = `${opts.start}s`;
      if (opts.end !== undefined) meta.end_offset = `${opts.end}s`;
      if (opts.fps !== undefined) meta.fps = opts.fps;
      if (Object.keys(meta).length) part.video_metadata = meta;
      return multi ? [{ text: videoLabel(v, i) }, part] : [part];
    });
    parts.push({ text: opts.prompt });
    const data = await this.request("POST", `${API_BASE}/v1beta/models/${opts.model}:generateContent`, {
      json: { contents: [{ role: "user", parts }] },
    });
    const cand = data?.candidates?.[0];
    const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
    if (!text) throw new ApiError(500, `Empty answer (${cand?.finishReason || data?.promptFeedback?.blockReason || "unknown reason"})`);
    return { text, usage: readUsage(data), api: "generateContent" };
  }
}
