from pathlib import Path
from tempfile import TemporaryDirectory
import io, subprocess, shutil, sys, tarfile

repo = Path(sys.argv[1])
base = "bf919dc701823ec9d08ded84b68db1477f82bf80"
subprocess.run(
    ["git", "diff", "--exit-code", base, "HEAD", "--", "site/package-lock.json", "site/package.json"],
    cwd=repo,
    check=True,
)
with TemporaryDirectory(prefix="base-marketing-") as temp:
    data = subprocess.check_output(
        ["git", "archive", base, "site", "db/migrations", "docs/handbook.html"], cwd=repo
    )
    with tarfile.open(fileobj=io.BytesIO(data)) as src:
        src.extractall(temp, filter="data")
    site = Path(temp) / "site"
    shutil.copytree(repo / "site" / "node_modules", site / "node_modules", symlinks=True)
    subprocess.run(["npm", "run", "build"], cwd=site, check=True)
