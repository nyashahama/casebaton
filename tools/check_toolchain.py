"""Check the native tools used to build, test and reproduce the offline handbook."""

import os
import platform
import re
import subprocess
import sys

from dev_db import ROOT, postgres_bin


def check(name, actual, expected):
    if actual != expected:
        raise SystemExit(f"{name}: expected {expected}, found {actual}")
    print(f"{name} {actual}", flush=True)


def output(*command):
    return subprocess.check_output(command, text=True, stderr=subprocess.STDOUT).strip()


def main():
    if os.geteuid() == 0:
        raise SystemExit("Run the local PostgreSQL workflow as a non-root user.")
    check("Python", platform.python_version(), (ROOT / ".python-version").read_text().strip())
    go = re.search(r"^go (\S+)$", (ROOT / "go.mod").read_text(), re.MULTILINE)
    check("Go", output("go", "env", "GOVERSION"), "go" + go[1])
    print(output(postgres_bin() / "postgres", "--version"), flush=True)
    dot = output("dot", "-V")
    match = re.search(r"graphviz version (\S+)", dot)
    check("Graphviz", match[1] if match else dot, "14.1.2")
    # Fontconfig reports the TrueType revision as a 16.16 fixed-point number.
    check("Font", output("fc-match", "-f", "%{family} %{fontversion}", "DejaVu Sans"), "DejaVu Sans 155320")


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Toolchain check failed: {error}")
