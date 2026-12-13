#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
if ! command -v python3 >/dev/null || ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then
  echo "Studio needs Python 3.10+ and FFmpeg. For Homebrew, run: brew install python ffmpeg"
  echo "See README.md for other installation options."
  exit 1
fi
exec python3 -I -B start.py "$@"
