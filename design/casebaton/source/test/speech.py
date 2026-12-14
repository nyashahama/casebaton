import numpy as np
from subprocess import check_output
from faster_whisper import WhisperModel
from pathlib import Path
import json, sys, os, re, difflib

model = WhisperModel(
    os.environ.get("ASR_MODEL", "base.en"),
    device="cpu",
    compute_type="int8",
    cpu_threads=2,
    num_workers=1,
)
chunks, info = model.transcribe(
    np.frombuffer(
        check_output(
            ["ffmpeg", "-v", "error", "-i", sys.argv[1], "-ar", "16000", "-ac", "1", "-f", "f32le", "-"]
        ),
        dtype="<f4",
    ),
    beam_size=5,
    language="en",
    condition_on_previous_text=False,
)
hyp = ""
for s in chunks:
    print(round(s.start, 2), round(s.end, 2), s.text)
    hyp += s.text + " "
source = " ".join(" ".join(x["lines"]) for x in json.loads(Path("movie/copy.json").read_text()))
clean = lambda s: re.sub(
    "[^a-z0-9 ]+",
    "",
    s.lower()
    .replace("casebaton", "case baton")
    .replace("forty-five", "45")
    .replace("anaesthesia", "anesthesia")
    .replace("eight", "8")
    .replace("five ", "5 "),
).split()
seq = difflib.SequenceMatcher(a=clean(source), b=clean(hyp), autojunk=False)
for op, i, j, k, l in seq.get_opcodes():
    if op != "equal":
        print(op, " ".join(seq.a[i:j]), "→", " ".join(seq.b[k:l]))
print("Normalised word sequence similarity", round(seq.ratio(), 4))
