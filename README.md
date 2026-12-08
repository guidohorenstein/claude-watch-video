# 🎬 watch-video: let Claude watch videos

[![CI](https://github.com/guidohorenstein/claude-watch-video/actions/workflows/ci.yml/badge.svg)](https://github.com/guidohorenstein/claude-watch-video/actions/workflows/ci.yml)
![Node 18+](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Zero dependencies](https://img.shields.io/badge/dependencies-0-blue)
![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)

**English** · [Español](README.es.md)

A [Claude Code](https://claude.com/claude-code) skill and plugin that gives Claude **real video understanding** by pairing it with Google Gemini.

Claude is great at reasoning, but it can't watch a video. At best it reads a transcript or a few frames. Gemini processes the whole thing, both the frames and the audio. **watch-video** connects the two:

- Gemini watches the video.
- Claude gets a detailed, timestamped report.
- Claude can pull still frames at key moments to look at them itself.

```
You:     Review this screen recording of our checkout and tell me what's hurting conversion.
         C:\Videos\checkout-test.mp4

Claude:  (uploads it to Gemini with the "ux" preset, grabs frames at the problem moments, looks at them)
         Found 6 issues. The worst is at 00:42: the "Pay" button sits below the fold on mobile
         and the user scrolls up and down for 8 seconds looking for it...
```

## ✨ Features

- **Any video source**:
  - local files (mp4, mov, webm, avi, mkv…)
  - public **YouTube** links, which Gemini watches directly with no download
  - **Instagram, TikTok, X, Vimeo, Loom** and 1,000+ more sites through [yt-dlp](https://github.com/yt-dlp/yt-dlp)
- **10 analysis presets**: full report, quick summary, verbatim transcript, YouTube chapters, tutorial → steps, **UX review**, **bug report**, **meeting minutes**, social media kit, and accessibility description.
- **Frames for Claude's own eyes**: `--frames auto` saves a JPG at every timestamp Gemini mentions, so Claude can verify visual details instead of trusting a second-hand description.
- **Compare videos**: send up to 10 in one request, for example "what changed between v1 and v2?"
- **Long videos, cheaper**: `--agentic` mode lets Gemini move through the video on its own instead of reading every frame. Google reports up to **88% fewer tokens** on long videos. On short clips the normal mode is cheaper, and the script tells you when a video is long enough to switch.
- **Smart cache**: uploads are reused for 48 h, so follow-up questions about the same video don't upload it again.
- **Clip and focus**: `--start/--end` for segments, `--fps` for fast action, and `--layers transcript` or `--layers frames` to pay only for what you need.
- **No timeouts**: requests run in the background on Gemini's side and are polled, so even hour-long videos finish.
- **Zero dependencies**: plain Node 18+. CI runs on Windows, macOS and Linux against an offline mock of the Gemini API.
- **Your key stays yours**: it's stored outside the repo, never printed, never sent to the chat.

## 🧠 How it works

```mermaid
sequenceDiagram
    participant U as You
    participant C as Claude Code
    participant S as watch-video script
    participant G as Gemini API
    U->>C: "What happens in demo.mp4?"
    C->>S: node watch-video.mjs demo.mp4 -P full
    S->>G: upload (cached 48 h)
    S->>G: interaction: video + preset prompt (background)
    G-->>S: timestamped report + token usage
    S-->>C: report (and frames/*.jpg with --frames)
    C->>C: reads report, looks at frames
    C-->>U: grounded answer with timestamps
```

## 🚀 Install

You need [Claude Code](https://claude.com/claude-code), [Node.js 18+](https://nodejs.org) and a free Gemini API key from **<https://aistudio.google.com/apikey>**.

### Option A: as a Claude Code plugin (recommended)

Inside Claude Code:

```
/plugin marketplace add guidohorenstein/claude-watch-video
/plugin install watch-video@watch-video
```

Then save your API key once, in a normal terminal:

```bash
npx github:guidohorenstein/claude-watch-video --setup
```

### Option B: clone and run the installer

```powershell
# Windows
git clone https://github.com/guidohorenstein/claude-watch-video.git
cd claude-watch-video
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

```bash
# macOS / Linux
git clone https://github.com/guidohorenstein/claude-watch-video.git
cd claude-watch-video
./install.sh
```

The installer copies the skill to `~/.claude/skills/watch-video`, asks for your key without showing it, and runs a health check.

### Optional extras

| Tool | Unlocks | Install |
|---|---|---|
| [ffmpeg](https://ffmpeg.org) | `--frames` (still frames for Claude) and duration detection | `winget install Gyan.FFmpeg` · `brew install ffmpeg` · `apt install ffmpeg` |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Instagram, TikTok, X, Vimeo, Loom… links | `winget install yt-dlp.yt-dlp` · `brew install yt-dlp` · `pip install yt-dlp` |

Run `--doctor` any time to check everything:

```
watch-video 1.0.0

OK  Node 22.19.0
OK  API key from ~/.gemini-video/config.json
OK  Key works (54 Gemini models)
OK  Model gemini-4-hydrogen
OK  Answer language: Spanish
OK  ffmpeg
--  yt-dlp (optional) — winget install yt-dlp.yt-dlp
OK  2 video(s) cached on Gemini
```

## 💬 Usage

Just talk to Claude. It loads the skill on its own:

> Watch `C:\Users\me\Videos\demo.mp4` and tell me what it's about

> Make YouTube chapters for https://www.youtube.com/watch?v=XXXX

> Turn this Loom into a step-by-step guide: https://www.loom.com/share/XXXX

> Write the minutes for `meeting.mp4`: decisions and action items

> Compare `landing-v1.mp4` and `landing-v2.mp4`. Which hero works better?

You can also call the skill directly from Claude Code's `/` menu.

### From the terminal

```bash
watch-video demo.mp4                                   # full report
watch-video demo.mp4 -p "When does the price show up?" # specific question
watch-video https://youtu.be/XXXX -P chapters          # preset
watch-video recording.mp4 -P ux --frames auto          # UX review + key frames
watch-video class.mp4 --agentic -P summary             # long video, fewer tokens
watch-video a.mp4 b.mp4 -p "What changed?"             # compare
watch-video talk.mp4 --layers transcript -P transcript # audio only, cheaper
```

> `watch-video` = `node skills/watch-video/scripts/watch-video.mjs` (or `npx github:guidohorenstein/claude-watch-video`).

| Presets (`-P`) | |
|---|---|
| `full` | Summary, timeline, speech, on-screen text, visual details *(default)* |
| `summary` | One-line gist and key points with timestamps |
| `transcript` | Verbatim, `[MM:SS] Speaker:` lines |
| `chapters` | Paste-ready YouTube chapters |
| `steps` | Tutorial → reproducible instructions with exact clicks and commands |
| `ux` | UX/UI issues table with severity and fixes |
| `bugs` | Repro steps, expected vs actual, error messages |
| `meeting` | Participants, decisions, action items, open questions |
| `social` | Hook score, best clips to cut, captions, hashtags |
| `describe` | Audio description and alt text for accessibility |

Run `--help` for every option.

## ⚙️ Configuration

`~/.gemini-video/config.json`, written by `--setup` or the installer:

```json
{ "api_key": "…", "lang": "es", "model": "gemini-4-hydrogen" }
```

Environment variables override the file: `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `GEMINI_VIDEO_MODEL` and `GEMINI_VIDEO_LANG`.

## 💸 Costs and privacy

- Usage counts against **your** Gemini quota, and the free tier is enough to try it out. Every run prints the tokens it used. As a reference, a 2-minute screen recording costs about 13k input tokens and a 19-second YouTube clip about 2k.
- Local videos are uploaded to Google's Files API and auto-expire after 48 h. Use `--no-cache` to delete right away, or `--purge` to delete everything you've uploaded.
- YouTube videos must be public.
- Don't send videos you aren't allowed to share with Google.

## 🛠️ Development

```bash
npm test        # unit tests + end-to-end tests against a local fake Gemini API (no key needed)
```

```
.claude-plugin/          plugin + marketplace manifests
skills/watch-video/
  SKILL.md               instructions Claude follows
  scripts/watch-video.mjs CLI entry point
  scripts/lib/           gemini client · presets · cache · media (ffmpeg/yt-dlp) · args · config
tests/                   node:test suites + mock Gemini server
install.ps1 / install.sh manual installers
```

PRs welcome, especially new presets. Each one is just a prompt in [`presets.mjs`](skills/watch-video/scripts/lib/presets.mjs).

## License

[MIT](LICENSE)
