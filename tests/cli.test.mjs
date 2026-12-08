// End-to-end: runs the real CLI against a local fake of the Gemini API.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startMockGemini } from "./helpers/mock-gemini.mjs";

const CLI = fileURLToPath(new URL("../skills/watch-video/scripts/watch-video.mjs", import.meta.url));
let mock, home, video;

before(async () => {
  mock = await startMockGemini();
  home = fs.mkdtempSync(path.join(os.tmpdir(), "wv-home-"));
  video = path.join(home, "clip.mp4");
  fs.writeFileSync(video, Buffer.alloc(64 * 1024, 7));
});
after(async () => {
  await mock.close();
  fs.rmSync(home, { recursive: true, force: true });
});

function run(args, env = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], {
      env: {
        ...process.env, GEMINI_API_KEY: "test-key", GOOGLE_API_KEY: "", GEMINI_API_BASE: mock.url,
        WATCH_VIDEO_HOME: home, GEMINI_VIDEO_MODEL: "", GEMINI_VIDEO_LANG: "en", ...env,
      },
    }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

test("uploads a local video, asks, prints the answer and usage", async () => {
  const r = await run([video, "-p", "What happens?"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Mock answer at 00:05/);
  assert.match(r.stderr, /Uploading clip\.mp4/);
  assert.match(r.stderr, /1,000 in \+ 60 out tokens/);
  assert.equal(mock.state.uploads, 1);
  const body = mock.state.interactions.at(-1);
  assert.equal(body.model, "gemini-4-hydrogen");
  assert.equal(body.background, true);
  assert.equal(body.input[0].type, "video");
  assert.equal(body.input[0].mime_type, "video/mp4");
  assert.match(body.input[1].text, /What happens\?/);
});

test("second question about the same file reuses the upload", async () => {
  const r = await run([video, "-P", "summary"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /uploaded earlier/);
  assert.equal(mock.state.uploads, 1);
  assert.match(mock.state.interactions.at(-1).input[1].text, /Summarize this video/);
});

test("YouTube links are passed straight through, with clip options", async () => {
  const yt = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
  const r = await run([yt, "--start", "0:05", "--end", "15", "--fps", "2", "--layers", "frames"]);
  assert.equal(r.code, 0, r.stderr);
  const v = mock.state.interactions.at(-1).input[0];
  assert.equal(v.uri, yt);
  assert.deepEqual(v.processing, { type: "static", start_offset: "5s", end_offset: "15s", fps: 2, content_layers: ["frames"] });
});

test("--agentic sends agentic processing", async () => {
  const r = await run(["https://youtu.be/abc", "--agentic"]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.state.interactions.at(-1).input[0].processing, "agentic");
});

test("several videos go in one request with labels", async () => {
  const second = path.join(home, "other.webm");
  fs.writeFileSync(second, Buffer.alloc(1024, 1));
  const r = await run([video, second, "-p", "Compare them"]);
  assert.equal(r.code, 0, r.stderr);
  const input = mock.state.interactions.at(-1).input;
  assert.deepEqual(input.map((p) => p.type), ["text", "video", "text", "video", "text"]);
  assert.match(input[0].text, /Video 1 \("clip\.mp4"\)/);
  assert.match(input[2].text, /Video 2 \("other\.webm"\)/);
  assert.equal(input[3].mime_type, "video/webm");
  assert.match(input[4].text, /Video 1 = "clip\.mp4"; Video 2 = "other\.webm"/);
});

test("--json and -o produce structured output", async () => {
  const out = path.join(home, "out", "report.md");
  const r = await run([video, "--json", "-o", out]);
  assert.equal(r.code, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.answer, "Mock answer at 00:05 and 01:10.");
  assert.equal(j.usage.input, 1000);
  assert.equal(j.sources[0].cached, true);
  assert.match(fs.readFileSync(out, "utf8"), /# Video analysis[\s\S]*Mock answer/);
});

test("--no-cache deletes the upload afterwards", async () => {
  const fresh = path.join(home, "fresh.mov");
  fs.writeFileSync(fresh, Buffer.alloc(2048, 3));
  const r = await run([fresh, "--no-cache"]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.state.deletes.length, 1);
  const cache = JSON.parse(fs.readFileSync(path.join(home, "cache.json"), "utf8"));
  assert.ok(!Object.keys(cache).some((k) => k.includes("fresh.mov")));
});

test("--doctor reports key and model", async () => {
  const r = await run(["--doctor"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Key works/);
  assert.match(r.stdout, /OK  Model gemini-4-hydrogen/);
});

test("--purge deletes cached uploads", async () => {
  const r = await run(["--purge"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Deleted \d+ upload/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, "cache.json"), "utf8")), {});
});

test("clear errors: bad key, missing file, missing key", async () => {
  let r = await run([video], { GEMINI_API_KEY: "wrong" });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /API key was rejected/);

  r = await run([path.join(home, "nope.mp4")]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /File not found/);

  r = await run([video], { GEMINI_API_KEY: "" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /No Gemini API key found/);
});

test("background interactions are polled until done", async () => {
  const slow = await startMockGemini({ backgroundPolls: 1, answer: "Done after polling" });
  const r = await run(["https://youtu.be/abc"], { GEMINI_API_BASE: slow.url });
  await slow.close();
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Done after polling/);
});
