"""Check the native tools needed to build and test CaseBaton."""

import os
import platform
import re
import subprocess
import sys

from dev_db import ROOT, postgres_bin


def output(*command):
    return subprocess.check_output(command, text=True, stderr=subprocess.STDOUT).strip()


def parse_version(raw):
    match = re.search(r"(\d+)\.(\d+)(?:\.(\d+))?", raw)
    if not match:
        raise SystemExit(f"Cannot parse version from: {raw}")
    return tuple(int(part or 0) for part in match.groups())


def require_min(name, actual_raw, minimum):
    actual = parse_version(actual_raw)
    if actual < minimum:
        req = ".".join(str(part) for part in minimum)
        raise SystemExit(f"{name}: expected >= {req}, found {actual_raw}")
    print(f"{name} {actual_raw}", flush=True)


def main():
    # PostgreSQL will refuse to start as root.
    if os.geteuid() == 0:
        raise SystemExit("Run the local PostgreSQL workflow as a non-root user.")
    require_min("Python", platform.python_version(), (3, 10, 0))
    require_min("Node", output("node", "--version").removeprefix("v"), (20, 0, 0))
    print(f"npm {output('npm', '--version')}", flush=True)
    go_mod = re.search(r"^go (\S+)$", (ROOT / "go.mod").read_text(), re.MULTILINE)
    if not go_mod:
        raise SystemExit("Cannot read Go version from go.mod")
    go_actual = subprocess.check_output(["go", "env", "GOVERSION"], text=True).strip().removeprefix("go")
    require_min("Go", go_actual, parse_version(go_mod[1]))
    print(output(postgres_bin() / "postgres", "--version"), flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Toolchain check failed: {error}")
