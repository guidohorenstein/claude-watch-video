// Ready-made analysis recipes. Each one is a prompt tuned for a common job.
// {LANG} is replaced with the answer language.

const RULES = `Ground rules:
- Base everything on what you actually see and hear. If something is unclear or not visible, say so instead of guessing.
- Use timestamps in MM:SS (or H:MM:SS for long videos) whenever you refer to a moment.
- Write the whole answer in {LANG}. Keep quotes of speech in their original language and add a translation in parentheses when it differs from {LANG}.`;

export const PRESETS = {
  full: {
    title: "Full report",
    description: "Summary, timeline, speech, on-screen text and visual details (default).",
    prompt: `Watch this whole video carefully (images and audio) and produce a detailed report:
1. **Summary** — 2 to 4 sentences.
2. **Timeline** — MM:SS markers with what is shown and what happens, including scene changes.
3. **What is said** — faithful transcript or close summary of the audio, naming speakers when they can be told apart.
4. **On-screen text** — titles, captions, UI labels, code, numbers.
5. **Visual details** — people, objects, places, style, colors, editing pace.`,
  },
  summary: {
    title: "Quick summary",
    description: "Short summary plus key points. Cheapest way to know what a video is about.",
    prompt: `Summarize this video:
- One-sentence gist.
- 3 to 7 key points, each with the MM:SS where it happens.
- Who it is for and what the viewer takes away.`,
  },
  transcript: {
    title: "Transcript",
    description: "Verbatim transcript with timestamps and speaker labels.",
    prompt: `Transcribe all speech in this video verbatim.
- Start each line with [MM:SS] and a speaker label (Speaker 1, Speaker 2… or their name if it is said or shown).
- Keep the original language. Mark unintelligible parts as [inaudible].
- Note meaningful non-speech audio in brackets, e.g. [music], [laughter], [applause].
- Do not summarize: this must be a full transcript. Only the label words may follow {LANG}.`,
  },
  chapters: {
    title: "YouTube chapters",
    description: "Chapter list ready to paste into a YouTube description.",
    prompt: `Split this video into chapters like a YouTube description.
- First line must be "00:00 <title>".
- One line per chapter: "MM:SS Short title" (max 6 words). Chapters at least 10 seconds apart.
- After the list, add a 2-sentence description of the video.`,
  },
  steps: {
    title: "Tutorial to steps",
    description: "Turns a tutorial or screen recording into reproducible step-by-step instructions.",
    prompt: `This video shows someone doing a task. Turn it into instructions another person can follow without watching it:
- Prerequisites (tools, accounts, files) if any are visible.
- Numbered steps with the MM:SS where each happens. Quote exact button names, menu paths, commands, URLs and values typed on screen.
- Gotchas or warnings mentioned or visible.
- The end result.`,
  },
  ux: {
    title: "UX review",
    description: "UX/UI critique of a screen recording or product demo, with severity and timestamps.",
    prompt: `Act as a senior UX designer reviewing this screen recording of a product.
1. What the user is trying to do, and whether they succeed.
2. Issues found — a table with: MM:SS | screen/element | problem | severity (high/medium/low) | suggested fix. Look for friction, hesitation, confusing copy, inconsistent UI, accessibility (contrast, size), errors, slow loading, dead ends.
3. What works well.
4. Top 3 changes to make first.`,
  },
  bugs: {
    title: "Bug report",
    description: "Writes a bug report from a recording: steps to reproduce, expected vs actual.",
    prompt: `This recording shows a bug or unexpected behavior in software. Write a bug report:
- **Title** — one line.
- **Environment** — OS, browser, app, versions, URLs, if visible.
- **Steps to reproduce** — numbered, with MM:SS.
- **Expected result** and **Actual result**.
- **Evidence** — exact error messages, codes, console output visible on screen, with MM:SS.
- **Notes** — anything else that helps a developer.`,
  },
  meeting: {
    title: "Meeting minutes",
    description: "Minutes for a recorded call or meeting: decisions, action items, open questions.",
    prompt: `This is a recorded meeting or call. Write the minutes:
- Participants (names if said or shown on screen).
- Topics discussed, with MM:SS.
- Decisions made.
- Action items as a checklist: owner — task — due date if mentioned.
- Open questions and risks.
- Anything shared on screen (slides, documents, numbers) that matters.`,
  },
  social: {
    title: "Social media kit",
    description: "Hook analysis, best clips to cut, captions and hashtags for reels/shorts/LinkedIn.",
    prompt: `Analyze this video as a social media editor:
1. The hook: what happens in the first 3 seconds and how strong it is (1–10), with a better alternative.
2. The 3 to 5 best moments to cut into short clips (MM:SS–MM:SS), each with why it works and an on-screen title.
3. A caption for Instagram/TikTok and one for LinkedIn.
4. 8 to 12 relevant hashtags.
5. Pacing, audio and subtitle improvements.`,
  },
  describe: {
    title: "Accessibility description",
    description: "Audio description / alt text for people who can't see the video.",
    prompt: `Write an audio description of this video for a blind or low-vision person.
- A one-paragraph overview.
- Then the description in order, with MM:SS, focusing on visual information that the audio alone does not convey (actions, expressions, settings, on-screen text).
- Finish with short alt text (max 250 characters).`,
  },
};

export function buildPrompt({ preset = "full", prompt, lang = "English", labels = [] }) {
  const p = PRESETS[preset];
  if (!p) throw new Error(`Unknown preset "${preset}". Available: ${Object.keys(PRESETS).join(", ")}`);
  const parts = [];
  if (labels.length > 1) {
    parts.push(`You are given ${labels.length} videos, in this order: ${labels.map((l, i) => `Video ${i + 1} = "${l}"`).join("; ")}. Refer to them as Video 1, Video 2, etc. Timestamps always belong to a specific video, e.g. "Video 2 @ 01:15".`);
  }
  if (prompt && preset === "full") {
    // A custom question replaces the default report.
    parts.push(prompt);
  } else {
    parts.push(p.prompt);
    if (prompt) parts.push(`Additional focus from the user:\n${prompt}`);
  }
  parts.push(RULES);
  return parts.join("\n\n").replaceAll("{LANG}", lang);
}

export const LANG_NAMES = {
  es: "Spanish", en: "English", pt: "Portuguese", fr: "French", it: "Italian", de: "German",
  ca: "Catalan", nl: "Dutch", ja: "Japanese", zh: "Chinese", ko: "Korean", ru: "Russian",
};

/** "es" -> "Spanish", "Spanish" -> "Spanish", "es-AR" -> "Spanish" */
export function langName(code) {
  if (!code) return "English";
  const short = String(code).toLowerCase().split(/[-_]/)[0];
  return LANG_NAMES[short] || code;
}
