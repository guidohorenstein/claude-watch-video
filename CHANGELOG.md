# Changelog

## 1.0.0 — 2026-12-08

First public release.

- Watch local files, YouTube links and (with yt-dlp) Instagram, TikTok, X, Vimeo, Loom and more.
- 10 analysis presets: full, summary, transcript, chapters, steps, ux, bugs, meeting, social, describe.
- `--frames auto|<times>`: save still frames (ffmpeg) so Claude can inspect key moments itself.
- Up to 10 videos per request for comparisons.
- `--agentic` mode for long videos (far fewer tokens).
- `--start/--end`, `--fps` and `--layers` to focus and save tokens.
- 48 h upload cache: follow-up questions don't re-upload. `--cache`, `--purge`, `--no-cache`.
- Background interactions with polling: no HTTP timeouts on long videos.
- Upload progress, retries with backoff, token usage report, `--json` and Markdown (`-o`) output.
- `--setup` and `--doctor`, Windows/macOS/Linux installers, Claude Code plugin + marketplace manifests.
- Zero dependencies; unit and end-to-end tests against a mock Gemini API; CI on 3 OSes × 3 Node versions.
