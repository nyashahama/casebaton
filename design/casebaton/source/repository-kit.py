"""Make a review patch and verify it in a temporary archive of the base revision."""

from pathlib import Path
from subprocess import check_call, run, check_output
import sys, tempfile, tarfile, shutil, io
from zipfile import ZipFile, ZIP_DEFLATED

base = "bf919dc701823ec9d08ded84b68db1477f82bf80"
studio = Path(__file__).resolve().parents[1]
project = Path(sys.argv[1]).resolve()
kit = studio / "repository"
patch = studio / "CaseBaton-README.patch"
includes = [
    "README.md",
    ".github/casebaton.jpg",
    ".github/casebaton-mobile.jpg",
    ".github/staff-report.png",
    ".github/media-credits.md",
    ".github/media/opening.png",
    ".github/media/opening-mobile.png",
    ".github/media/today-mobile.png",
    ".github/media/today.png",
    ".github/media/overview.mp4",
    ".github/media/overview.vtt",
    ".github/media/transcript.md",
]


def diff(basepath, *args):
    p = run(["git", "diff", "--no-index", "--binary", "--no-color", *args], stdout=-1, cwd=basepath)
    assert p.returncode == 1, (p.returncode, args)
    return p.stdout


with tempfile.TemporaryDirectory(prefix="cb-docs-") as tmp:
    scratch = Path(tmp)
    original = scratch / "a"
    proposal = scratch / "b"
    original.mkdir()
    proposal.mkdir()
    buf = check_output(["git", "-C", project, "archive", "--format=tar", base])
    with tarfile.open(fileobj=io.BytesIO(buf), mode="r:") as bundle:
        bundle.extractall(original, filter="data")
    before = {p.relative_to(original): p.read_bytes() for p in original.rglob("*") if p.is_file()}
    shutil.copy(kit / "README.md", proposal / "README.md")
    data = diff(scratch, "--no-prefix", "a/README.md", "b/README.md")
    for file in includes[1:]:
        assert not (original / file).exists(), file
        data += diff(kit, "/dev/null", file)
    patch.write_bytes(data)
    check_call(["git", "apply", "--check", patch], cwd=original)
    check_call(["git", "apply", patch], cwd=original)
    for file in includes:
        assert (original / file).read_bytes() == (kit / file).read_bytes(), file
    changed = {
        str(p.relative_to(original))
        for p in original.rglob("*")
        if p.is_file() and p.read_bytes() != before.get(p.relative_to(original))
    }
    assert changed == set(includes), changed
    check_call(["make", "test-docs", "PYTHON=" + str(project / ".venv/bin/python")], cwd=original)
    check_call(
        [project / ".venv/bin/python", studio / "source/repo-preview.py", original],
        cwd=studio / "source",
    )
with ZipFile(studio / "CaseBaton-GitHub.zip", "w", compression=ZIP_DEFLATED, compresslevel=7) as pack:
    for file in includes:
        pack.write(kit / file, file)
with ZipFile(studio / "CaseBaton-GitHub.zip") as pack:
    assert pack.testzip() is None
    for file in includes:
        assert pack.read(file) == (kit / file).read_bytes()
print(
    "README patch applies against",
    base,
    "and reproduces all",
    len(includes),
    "files in the ZIP. No other files changed.",
)
