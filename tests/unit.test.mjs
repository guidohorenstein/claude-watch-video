import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseArgs } from "../skills/watch-video/scripts/lib/args.mjs";
import { UploadCache } from "../skills/watch-video/scripts/lib/cache.mjs";
import { buildPrompt, langName, PRESETS } from "../skills/watch-video/scripts/lib/presets.mjs";
import {
  collectText, extractTimestamps, formatBytes, formatClock, isYouTube, parseTime, readUsage, slug,
} from "../skills/watch-video/scripts/lib/util.mjs";

test("parseTime accepts seconds, clocks and h/m/s", () => {
  assert.equal(parseTime("90"), 90);
  assert.equal(parseTime("90s"), 90);
  assert.equal(parseTime("1:30"), 90);
  assert.equal(parseTime("01:02:03"), 3723);
  assert.equal(parseTime("1m30s"), 90);
  assert.equal(parseTime("2h"), 7200);
  assert.equal(parseTime("12.5"), 12.5);
  assert.throws(() => parseTime("abc"));
});

test("formatClock and formatBytes", () => {
  assert.equal(formatClock(5), "00:05");
  assert.equal(formatClock(70), "01:10");
  assert.equal(formatClock(3723), "1:02:03");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(15 * 1024 * 1024), "15 MB");
});

test("isYouTube recognizes common link shapes", () => {
  for (const u of ["https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "https://youtube.com/shorts/abc", "https://m.youtube.com/watch?v=x"]) {
    assert.ok(isYouTube(u), u);
  }
  assert.ok(!isYouTube("https://vimeo.com/123"));
  assert.ok(!isYouTube("C:\\videos\\youtube.com.mp4"));
});

test("extractTimestamps finds, dedupes, sorts and caps", () => {
  const text = "At 00:05 a logo; [01:10] a price; again 00:05; time 1:02:03; not a time 99:99; ratio 16:9";
  assert.deepEqual(extractTimestamps(text), [5, 70, 3723]);
  assert.deepEqual(extractTimestamps(text, { maxSeconds: 100 }), [5, 70]);
  const many = Array.from({ length: 20 }, (_, i) => `00:${String(i * 2).padStart(2, "0")}`).join(" ");
  const picked = extractTimestamps(many, { max: 5 });
  assert.equal(picked.length, 5);
  assert.equal(picked[0], 0);
  assert.equal(picked.at(-1), 38);
});

test("collectText skips thoughts and gathers text", () => {
  const data = [{ type: "thought", text: "secret" }, { type: "model_output", content: [{ type: "text", text: "hello" }, { text: "world" }] }];
  assert.deepEqual(collectText(data), ["hello", "world"]);
});

test("readUsage normalizes both API shapes", () => {
  assert.deepEqual(readUsage({ usage: { total_input_tokens: 10, total_output_tokens: 2, total_tokens: 12 } }),
    { input: 10, output: 2, thoughts: undefined, toolUse: undefined, total: 12 });
  assert.equal(readUsage({ usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 } }).total, 10);
  assert.equal(readUsage({}), undefined);
});

test("slug makes safe folder names", () => {
  assert.equal(slug("Clase eccommerce.mp4"), "Clase-eccommerce.mp4");
  assert.equal(slug("Reunión: año 2026!"), "Reunion-ano-2026");
});

test("parseArgs handles sources, flags and validation", () => {
  const o = parseArgs(["a.mp4", "b.mp4", "-P", "ux", "--start=1:00", "--end", "2:00", "--fps", "2", "--layers", "frames,audio", "--frames", "0:05,1:10"]);
  assert.deepEqual(o.sources, ["a.mp4", "b.mp4"]);
  assert.equal(o.preset, "ux");
  assert.equal(o.start, 60);
  assert.equal(o.end, 120);
  assert.equal(o.fps, 2);
  assert.deepEqual(o.layers, ["frames", "audio"]);
  assert.deepEqual(o.frames, [5, 70]);
  assert.equal(parseArgs(["x", "--frames", "auto"]).frames, "auto");
  assert.throws(() => parseArgs(["--fps", "30"]));
  assert.throws(() => parseArgs(["--layers", "smell"]));
  assert.throws(() => parseArgs(["--start", "10", "--end", "5"]));
  assert.throws(() => parseArgs(["--bogus"]));
  assert.throws(() => parseArgs(Array.from({ length: 11 }, (_, i) => `${i}.mp4`)));
});

test("buildPrompt: presets, custom questions, language and multi-video labels", () => {
  const full = buildPrompt({ lang: "Spanish" });
  assert.match(full, /Timeline/);
  assert.match(full, /in Spanish/);
  assert.doesNotMatch(full, /\{LANG\}/);

  const custom = buildPrompt({ prompt: "When does the logo show up?", lang: "English" });
  assert.match(custom, /When does the logo show up\?/);
  assert.doesNotMatch(custom, /Timeline/);

  const ux = buildPrompt({ preset: "ux", prompt: "Focus on the checkout", lang: "English" });
  assert.match(ux, /senior UX designer/);
  assert.match(ux, /Additional focus from the user:\nFocus on the checkout/);

  const multi = buildPrompt({ labels: ["a.mp4", "b.mp4"], lang: "English" });
  assert.match(multi, /Video 1 = "a.mp4"; Video 2 = "b.mp4"/);

  assert.throws(() => buildPrompt({ preset: "nope" }));
  for (const name of Object.keys(PRESETS)) assert.ok(buildPrompt({ preset: name }).length > 100, name);
});

test("langName maps codes", () => {
  assert.equal(langName("es"), "Spanish");
  assert.equal(langName("es-AR"), "Spanish");
  assert.equal(langName("Klingon"), "Klingon");
  assert.equal(langName(undefined), "English");
});

test("UploadCache stores, expires and prunes entries", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wv-cache-"));
  const file = path.join(dir, "cache.json");
  let now = Date.parse("2026-01-01T00:00:00Z");
  const cache = new UploadCache(file, () => now);
  cache.set("k", { name: "files/1", uri: "u", mimeType: "video/mp4", expirationTime: "2026-01-03T00:00:00Z" });
  assert.equal(new UploadCache(file, () => now).get("k").uri, "u");
  now = Date.parse("2026-01-02T23:45:00Z"); // within the 30 min safety margin
  assert.equal(new UploadCache(file, () => now).get("k"), undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});
