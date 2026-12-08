#!/usr/bin/env bash
# watch-video installer for macOS / Linux
#   ./install.sh             install the skill + set the API key
#   ./install.sh --key-only  only change the API key
#   ./install.sh --skip-key  only copy/update the skill
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
SKILL_SRC="$REPO/skills/watch-video"
SKILL_DST="$HOME/.claude/skills/watch-video"
MODE="${1:-}"

echo "=== watch-video: let Claude watch videos with Gemini ==="

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 18 or newer is required: https://nodejs.org"; exit 1
fi
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  echo "Node.js 18 or newer is required: https://nodejs.org"; exit 1
fi

if [ "$MODE" != "--key-only" ]; then
  mkdir -p "$HOME/.claude/skills"
  rm -rf "$SKILL_DST"
  cp -R "$SKILL_SRC" "$SKILL_DST"
  echo "Skill installed in $SKILL_DST"
fi

CLI="$SKILL_DST/scripts/watch-video.mjs"
[ -f "$CLI" ] || CLI="$SKILL_SRC/scripts/watch-video.mjs"

if [ "$MODE" != "--skip-key" ]; then
  node "$CLI" --setup
fi

echo
node "$CLI" --doctor || true
echo
echo "Done. Open a NEW Claude Code session and ask: 'watch this video: ~/Movies/demo.mp4'"
