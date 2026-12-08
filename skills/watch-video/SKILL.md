---
name: watch-video
description: Watch and understand videos by sending them to Google Gemini, which processes the real frames and audio, then work with its report (timeline, transcript, on-screen text, answers). Use whenever the user wants to watch, see, analyze, summarize, transcribe, review, compare or ask anything about a video, clip, screen recording, reel, short, meeting recording or YouTube/Instagram/TikTok/Vimeo/Loom link, instead of guessing from a title or a few frames. Also for YouTube chapters, UX reviews of recordings, bug reports from screen captures, meeting minutes, and social media clip ideas. Ver, mirar, analizar, resumir o transcribir un video.
argument-hint: <video file or link> [what you want to know]
---

# watch-video

You can't watch video natively. This skill hands the video to Gemini, which samples the frames and hears the audio, and returns a text report. You then reason over that report, and you can pull **still frames** at key moments to look at them yourself.

Gemini's report is second-hand evidence. It's usually accurate and detailed. When a precise visual detail matters (a number, a UI label, a color, who did what), check it with `--frames` before stating it as fact.

## Run it

```bash
node "${CLAUDE_SKILL_DIR}/scripts/watch-video.mjs" <video> [<video> ...] [options]
```

`<video>` can be:
- a local file (mp4, mov, webm, avi, mkv…)
- a public YouTube link
- any web video link: Instagram, TikTok, X, Vimeo, Loom… These need `yt-dlp` installed.
- a Gemini file URI

You can pass up to 10 videos in one call.

- stdout carries the answer and stderr carries progress plus a usage line (time and tokens).
- Large uploads and long videos can take minutes. Use a generous timeout (10 min) or run it in the background.
- Each upload stays cached on Gemini for 48 h, so follow-up questions about the same file skip the upload and return quickly. Ask as many follow-ups as you need.

## Pick what to ask

Prefer a **preset** when the request matches one, and a **specific prompt** (`-p`) when the user has a concrete question. You can combine them: `-P ux -p "focus on the checkout"`.

| Preset (`-P`) | Use for |
|---|---|
| `full` (default) | "What's in this video?" Summary, timeline, speech, on-screen text, visuals |
| `summary` | A quick gist with key points, the cheapest option |
| `transcript` | A verbatim transcript with [MM:SS] and speakers |
| `chapters` | YouTube chapters ready to paste |
| `steps` | A tutorial or screen recording turned into reproducible steps |
| `ux` | UX/UI critique of a product recording: issues table with severity |
| `bugs` | A bug report from a recording: repro steps, expected vs actual |
| `meeting` | Minutes: decisions, action items, owners |
| `social` | Hook, best clips to cut, captions, hashtags |
| `describe` | Accessibility audio description and alt text |

Write `-p` prompts that are concrete and ask for MM:SS when location matters. For example, "List every price shown, with the timestamp" works better than "tell me about prices".

The answer language defaults to the user's configured language. Override it with `-l es` or `-l en` to match the conversation.

## Options that matter

| Option | When |
|---|---|
| `--frames auto` | Saves a JPG at each timestamp the answer mentions (needs ffmpeg). **Then open the images with the Read tool and look.** Use it for UX/design reviews, visual QA, or whenever the user needs certainty about what's on screen. `--frames 0:12,1:30` picks exact moments. |
| `--start 2:00 --end 5:30` | Only a segment |
| `--fps 5` | Fast action or quick UI changes (default 1, max 24). Use lower, e.g. `0.2`, for slow, long videos |
| `--layers transcript` | Only speech is needed: cheaper. `--layers frames` skips audio |
| `--agentic` | **Long videos only (over 30–40 min)**: Gemini navigates the video itself and uses far fewer tokens. On short videos it costs *more* than the default mode, so don't use it there. The script suggests it when it detects a long file |
| `-o report.md` | The user wants the analysis saved |
| `--json` | You need structured output: answer, usage, frames, sources |
| `--no-cache` | Sensitive video: delete it from Gemini right after |

Comparing videos: pass several files plus a prompt such as `-p "What changed between Video 1 and Video 2?"`. Gemini labels them Video 1, Video 2, and so on.

## Workflow

1. Work out what the user actually needs: an overview, a specific answer, or a deliverable such as chapters, a bug report or minutes.
2. Run the script with the right preset, prompt and language.
3. If visuals matter, re-run with `--frames auto` (cached, so no re-upload) and view the saved frames.
4. Answer the user based on the report. Say it comes from Gemini watching the video. Point to timestamps so they can check.
5. For follow-up questions, run again with a new `-p`. Don't re-describe the whole video from memory.

## Setup and errors

The API key lives in `~/.gemini-video/config.json` or in the `GEMINI_API_KEY` environment variable. **Never ask the user to paste the key into the chat, and never print it.** If it's missing, tell the user to run this command in their own terminal:

```
node "<path to this skill>/scripts/watch-video.mjs" --setup
```

`--doctor` checks the key, the model, ffmpeg, yt-dlp and the cache.

| Error | What to do |
|---|---|
| `No Gemini API key found` | The user runs `--setup` in a terminal |
| Model not found (404) | Run `--doctor` to see the available models, then pass `-m <model>` |
| 429, quota or rate limit | Wait, try `--agentic`, or use a lighter model |
| 403 on YouTube | The video is private or unlisted. Ask for a public link or the file |
| Link isn't a direct video | Needs yt-dlp: `winget install yt-dlp.yt-dlp` / `brew install yt-dlp` |
| `--frames` needs ffmpeg | `winget install Gyan.FFmpeg` / `brew install ffmpeg` |

Limits: up to 2 GB per file on the free tier (20 GB paid). Roughly 1 hour of video fits in one normal request; use `--agentic` or segments for longer ones.
