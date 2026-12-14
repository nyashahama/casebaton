#!/usr/bin/env bash
# Give the standalone film one embedded subtitle stream. The HTML player
# uses WebVTT directly, so remove the duplicate track from its MP4 file.
set -euo pipefail
out="${DESIGN:-..}"
mkdir -p "$out/repository/.github/media"
small="$out/repository/.github/media/overview.mp4"
if [[ "${1:-}" != "--inline-only" ]]; then
 ffmpeg -nostdin -hide_banner -loglevel error -y -threads 2 -i "$out/film/CaseBaton.mp4" -map 0:v:0 -map 0:a:0 -map 0:s:0 -map_chapters 0 -map_metadata 0 -c:v libx264 -threads 2 -preset medium -crf 22 -g 60 -pix_fmt yuv420p -c:a copy -c:s copy -movflags +faststart "$small"
fi
ffmpeg -nostdin -hide_banner -loglevel error -y -i "$small" -map 0:v:0 -map 0:a:0 -map_chapters 0 -c copy -movflags +faststart "$out/film/CaseBaton-web.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,duration,nb_frames -of csv=p=0 "$out/film/CaseBaton-web.mp4"
