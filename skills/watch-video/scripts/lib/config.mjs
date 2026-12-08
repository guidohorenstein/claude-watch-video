// Where the API key and preferences live, and the interactive `--setup`.
//
// Lookup order for the key: GEMINI_API_KEY -> GOOGLE_API_KEY -> ~/.gemini-video/config.json
// The key is never printed or logged.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { UserError } from "./util.mjs";

export const DEFAULT_MODEL = "gemini-4-hydrogen";
export const HOME_DIR = process.env.WATCH_VIDEO_HOME || path.join(os.homedir(), ".gemini-video");
export const CONFIG_PATH = path.join(HOME_DIR, "config.json");

export function readJson(file, fallback = {}) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch {
    return fallback;
  }
}

export function writePrivateJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
}

export function loadConfig() {
  const file = readJson(CONFIG_PATH);
  return {
    apiKey: (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || file.api_key || "").trim(),
    keySource: process.env.GEMINI_API_KEY ? "GEMINI_API_KEY" : process.env.GOOGLE_API_KEY ? "GOOGLE_API_KEY" : file.api_key ? CONFIG_PATH : null,
    model: process.env.GEMINI_VIDEO_MODEL || file.model || DEFAULT_MODEL,
    lang: process.env.GEMINI_VIDEO_LANG || file.lang || guessLang(),
    file,
  };
}

export function requireKey(config) {
  if (!config.apiKey) {
    throw new UserError(
      "No Gemini API key found.\n" +
      "  Run:  node watch-video.mjs --setup\n" +
      `  or create ${CONFIG_PATH} with {"api_key": "YOUR_KEY"}\n` +
      "  or set the GEMINI_API_KEY environment variable.\n" +
      "  Get a free key at https://aistudio.google.com/apikey"
    );
  }
  return config.apiKey;
}

export function guessLang() {
  const loc = Intl.DateTimeFormat().resolvedOptions().locale || process.env.LANG || "en";
  return loc.toLowerCase().split(/[-_.]/)[0] || "en";
}

/** Reads a line without echoing it (for the API key). Falls back to plain stdin when piped. */
export function askHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      let buf = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (c) => (buf += c));
      process.stdin.on("end", () => resolve(buf.split(/\r?\n/)[0].trim()));
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (s) => {
      if (!muted) rl.output.write(s);
      else if (s.includes("\n") || s.includes("\r")) rl.output.write("\n");
    };
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
    muted = true;
  });
}

export function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (a) => { rl.close(); resolve(a.trim()); });
  });
}

/** Interactive setup. `validate(key)` should throw if the key doesn't work. */
export async function runSetup({ validate, out = console.log }) {
  const current = readJson(CONFIG_PATH);
  out("\nwatch-video setup");
  out("Get a free Gemini API key at https://aistudio.google.com/apikey\n");
  const hint = current.api_key ? " (Enter keeps the saved one)" : "";
  const typed = await askHidden(`Paste your Gemini API key — it won't be shown${hint}: `);
  const apiKey = typed || current.api_key;
  if (!apiKey) throw new UserError("No key entered. Nothing was saved.");

  out("Checking the key...");
  await validate(apiKey);
  out("Key works.");

  let lang = current.lang || guessLang();
  let model = current.model || DEFAULT_MODEL;
  if (process.stdin.isTTY) {
    lang = (await ask(`Answer language (es, en, pt, ...) [${lang}]: `)) || lang;
    model = (await ask(`Gemini model [${model}]: `)) || model;
  }
  writePrivateJson(CONFIG_PATH, { ...current, api_key: apiKey, lang, model });
  out(`Saved to ${CONFIG_PATH} (readable only by you). It lives outside any repo.`);
  return { lang, model };
}
