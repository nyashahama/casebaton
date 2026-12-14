"""Generate the voice and the original, lightly scored walkthrough mix from copy.json."""

from pathlib import Path
import json, sys, os, math
import numpy as np
from scipy.io import wavfile
import onnxruntime as ort
from kokoro_onnx import Kokoro

here = Path(__file__).resolve().parent
output = Path(os.environ.get("DESIGN", here.parent.parent)) / "film"
output.mkdir(exist_ok=True, parents=True)
models = Path(sys.argv[1]).expanduser()
sr = 24000
entries = json.loads((here / "copy.json").read_text())
opts = ort.SessionOptions()
opts.intra_op_num_threads = 2
opts.inter_op_num_threads = 1
voice = Kokoro.from_session(
    ort.InferenceSession(str(models / "kokoro.onnx"), opts, providers=["CPUExecutionProvider"]),
    str(models / "voices.bin"),
)


def produce(text):
    spoken = text.replace("CaseBaton", "Case Baton").replace("’", "'")
    arr, hz = voice.create(spoken, voice="bf_emma", speed=1.04, lang="en-gb")
    assert hz == sr
    nz = np.flatnonzero(np.abs(arr) > 0.002)
    arr = arr[max(0, nz[0] - 600) : nz[-1] + 1000].copy()
    arr[:190] *= np.linspace(0, 1, 190)
    arr[-500:] *= np.linspace(1, 0, 500)
    level = max(0.005, np.sqrt(np.mean(arr**2)))
    return np.tanh(arr * (0.118 / level)) * 0.96


timeline = []
cues = []
audio = []


def sec(n):
    return round(n / sr, 4)


def stamp(n):
    ms = round(1000 * n / sr)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"


def pad(d):
    audio.append(np.zeros(round(sr * d), dtype="float32"))


def now():
    return sum(map(len, audio))


def caption(text, start, end):
    if len(text) > 66:
        words = text.split()
        br = min(
            range(1, len(words)),
            key=lambda i: (
                abs(len(" ".join(words[:i])) - len(text) / 2)
                + (8 if words[i - 1] in ("the", "a", "to", "and", "who") else 0)
            ),
        )
        text = " ".join(words[:br]) + "\n" + " ".join(words[br:])
    cues.append(f"{stamp(start)} --> {stamp(end)}\n{text}")


transcript = [
    "CaseBaton | A change to Monday’s list",
    "Fictional records. Illustrated workflow with synthetic narration.",
    "",
]
for idx, item in enumerate(entries):
    start = now()
    pad(0.42 if idx == 0 else 0.19)
    transcript.append(stamp(start)[3:8] + "  " + item["chapter"])
    anchors = []
    for j, line in enumerate(item["lines"]):
        if j:
            pad(0.23)
        arr = produce(line)
        a = now()
        anchors.append(sec(a - start))
        audio.append(arr)
        caption(line, a - 600, now() + round(sr * 0.14))
        transcript.append(line)
    transcript.append("")
    pad(0.38 if idx < 8 else 1.28)
    timeline.append(
        dict(
            index=idx,
            start=sec(start),
            duration=sec(now() - start),
            anchors=anchors,
            headline=item["headline"],
            chapter=item["chapter"],
        )
    )
    print(idx + 1, stamp(start), round(sec(now() - start), 2), item["chapter"], anchors, flush=True)
samples = np.concatenate(audio)
padsize = math.ceil(len(samples) / (sr / 30)) * int(sr / 30) - len(samples)
samples = np.pad(samples, (0, padsize))
duration = len(samples) / sr
(here / "timing.json").write_text(
    json.dumps(dict(rate=30, seconds=duration, frames=len(samples) // 800, scenes=timeline), indent=2)
    + "\n"
)
(output / "CaseBaton.vtt").write_text("WEBVTT\n\n" + "\n\n".join(cues) + "\n")
(output / "Transcript.txt").write_text("\n".join(transcript) + "\ncasebaton.com\n")
# Gentle electric keys and a soft pulse. All waveforms are generated here.
score = np.zeros((len(samples), 2), dtype="float32")


def key(at, midi, level, length, pan=0, tone=0):
    pos = round(sr * at)
    count = min(round(sr * length), len(score) - pos)
    if count < 12:
        return
    t = np.arange(count, dtype="float64") / sr
    x = 2 * math.pi * (440 * 2 ** ((midi - 69) / 12)) * t
    if tone == 1:
        y = (np.sin(x) + 0.11 * np.sin(1.999 * x)) * np.exp(-33 * t) * (1 - np.exp(-370 * t))
    elif tone == 2:
        y = np.sin(x) * np.exp(-2.2 * t) * (1 - np.exp(-11 * t))
    else:
        y = (
            (
                np.sin(x + 0.25 * np.sin(2.002 * x) * np.exp(-2.4 * t))
                + 0.16 * np.sin(x * 2.006)
                + 0.04 * np.sin(x * 4.01)
            )
            * np.exp(-1.4 * t)
            * (1 - np.exp(-56 * t))
        )
    y *= np.minimum(1, np.maximum(0, (length - t) * 4))
    for c, g in enumerate((1 - pan, 1 + pan)):
        score[pos : pos + count, c] += y * (level * math.sqrt(g))


beat = 60 / 88
chords = [
    (38, 54, 57, 61, 64),
    (33, 52, 59, 61, 64),
    (30, 52, 56, 57, 61),
    (28, 52, 56, 59, 66),
    (38, 54, 57, 61, 64),
    (33, 52, 57, 59, 64),
    (35, 54, 57, 62, 66),
    (28, 52, 56, 59, 64),
]
for bar, start in enumerate(np.arange(0, duration - 2.6, beat * 4)):
    chord = chords[bar % len(chords)]
    for j, n in enumerate(chord):
        key(
            start + [0, 0, 0.045, 0.088, 0.122][j],
            n,
            [0.55, 0.31, 0.27, 0.16, 0.17][j],
            4.2,
            [-0.02, -0.25, 0.27, 0.04, 0.44][j],
            2 if j == 0 else 0,
        )
    if bar % 2 == 0:
        key(start + 2.5 * beat, chord[2] + 12, 0.115, 2.32, -0.21)
    if bar % 4 == 1:
        key(start + 1.5 * beat, chord[3] + 12, 0.092, 1.83, 0.21)
    if bar % 4 == 2:
        key(start + 3.5 * beat, chord[4], 0.096, 1.68, 0.23)
for n in (38, 50, 54, 57, 61, 64):
    key(duration - 2.72 + (n - 38) * 0.006, n, 0.33 if n == 38 else 0.15, 3.3, 0.03)
for d, amp in ((0.19, 0.078), (0.26, 0.07), (0.4, 0.073), (0.51, 0.041)):
    off = round(sr * d)
    score[off:] += amp * score[:-off, ::-1]
score /= max(0.0001, np.sqrt(np.mean(score**2)))
t = np.arange(len(samples)) / sr
level = np.interp(
    t,
    [0, 0.17, 0.4, 2, duration - 5, duration - 1.4, duration - 0.95, duration - 0.12],
    [0, 0.025, 0.022, 0.012, 0.013, 0.024, 0.022, 0],
)
mix = samples[:, None] + score * level[:, None]
wavfile.write(here / "mix.wav", sr, np.int16(np.tanh(mix * 1.22) * 30500))
print("seconds", duration, "cues", len(cues), "frames", len(samples) // 800)
