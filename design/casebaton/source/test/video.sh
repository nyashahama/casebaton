#!/usr/bin/env bash
# Compare the encoded motion study and the smaller offline copy.
set -euo pipefail
dir="${DESIGN:-..}/film"
out="${1:-$(mktemp -d)}"
mkdir -p "$out"
for movie in CaseBaton CaseBaton-web overview; do
 f="$dir/$movie.mp4"
 if [[ "$movie" == overview ]]; then f="$dir/../repository/.github/media/overview.mp4"; fi
 ffprobe -v error -show_format -show_chapters -show_streams -of json "$f" >"$out/$movie.json"
 if [[ "$movie" != CaseBaton-web ]]; then ffmpeg -nostdin -loglevel error -y -i "$f" -map 0:s:0 -f webvtt "$out/$movie.vtt"; fi
 ffmpeg -nostdin -loglevel error -i "$f" -map 0:a:0 -c copy -f hash -hash sha256 - >"$out/$movie.audio"
done
cmp "$out/CaseBaton.audio" "$out/CaseBaton-web.audio"
python3 - "$dir" "$out" <<'PY'
import json, re, sys
from pathlib import Path
base, out = map(Path, sys.argv[1:])
timing=json.loads(Path("movie/timing.json").read_text())
def cues(f):
    return [' '.join(block.splitlines()[1:]).strip() for block in f.read_text().strip().split('\n\n')[1:]]
keys=cues(base/'CaseBaton.vtt')
for name in ['CaseBaton', 'CaseBaton-web', 'overview']:
    info=json.loads((out/f'{name}.json').read_text())
    streams=info['streams']
    v=streams[0]
    assert v['codec_name']=='h264' and (v['width'],v['height'])==(1920,1080)
    assert int(v['nb_frames'])==timing['frames']
    assert v['avg_frame_rate']=='30/1' and float(v['duration'])==timing['seconds']
    assert streams[1]['codec_name']=='aac' and int(streams[1]['channels'])==2
    if name=='CaseBaton-web':
        assert not any(s['codec_type']=='subtitle' for s in streams)
    else:
        assert streams[2]['codec_name']=='mov_text'
        assert cues(out/f'{name}.vtt')==keys and len(keys)==15
    assert len(info['chapters'])==len(timing['scenes'])==9
    for chapter,scene in zip(info['chapters'],timing['scenes']):
        assert abs(float(chapter['start_time']) - scene['start']) < 0.04
    print(name, v['nb_frames'],'frames. Audio, captions, chapter timings and duration passed.')
PY
ffmpeg -nostdin -hide_banner -i "$dir/CaseBaton.mp4" -af ebur128=peak=true -vn -f null - >"$out/audio.log" 2>&1
tail -13 "$out/audio.log"
ffmpeg -nostdin -hide_banner -threads 2 -i "$dir/CaseBaton.mp4" -threads 2 -i "$dir/CaseBaton-web.mp4" -filter_complex '[0:v][1:v]ssim' -an -sn -f null - >"$out/compare.log" 2>&1
tr "\r" "\n" < "$out/compare.log" | grep SSIM | cut -c1-212 | tail -1
ffmpeg -nostdin -threads 2 -loglevel error -y -i "$dir/CaseBaton-web.mp4" -vf "select='eq(n,135)+eq(n,352)+eq(n,478)+eq(n,649)+eq(n,782)+eq(n,935)+eq(n,1110)+eq(n,1312)+eq(n,1448)',scale=480:270:flags=lanczos,tile=3x3:padding=8:margin=8:color=white" -frames:v 1 -threads 2 "$out/encoded.png"
