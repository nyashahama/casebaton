"""Check the native tools used to build, test and reproduce the offline handbook."""

import json
import os
import platform
import re
import subprocess
import sys

from dev_db import ROOT, postgres_bin


# Stop setup at the first mismatch and show both versions.
def check(name, actual, expected):
    if actual != expected:
        raise SystemExit(f"{name}: expected {expected}, found {actual}")
    print(f"{name} {actual}", flush=True)


# Some tools, including dot -V, print their version on stderr.
def output(*command):
    return subprocess.check_output(command, text=True, stderr=subprocess.STDOUT).strip()


def main():
    # PostgreSQL will refuse to start as root.
    if os.geteuid() == 0:
        raise SystemExit("Run the local PostgreSQL workflow as a non-root user.")
    check("Python", platform.python_version(), (ROOT / ".python-version").read_text().strip())
    check("Node", output("node", "--version").removeprefix("v"), (ROOT / ".node-version").read_text().strip())
    manager = json.loads((ROOT / "staffweb/package.json").read_text())["packageManager"]
    check("npm", output("npm", "--version"), manager.removeprefix("npm@"))
    # Read the same Go version that the Makefile uses for builds.
    go = re.search(r"^go (\S+)$", (ROOT / "go.mod").read_text(), re.MULTILINE)
    # Read stdout only: the first run prints "go: downloading ..." on stderr while it fetches the toolchain.
    check("Go", subprocess.check_output(["go", "env", "GOVERSION"], text=True).strip(), "go" + go[1])
    print(output(postgres_bin() / "postgres", "--version"), flush=True)
    # The rendered diagrams depend on the Graphviz version and the font.
    dot = output("dot", "-V")
    match = re.search(r"graphviz version (\S+)", dot)
    check("Graphviz", match[1] if match else dot, "14.1.2")
    # Fontconfig gives the font revision as an integer scaled by 65536.
    check("Font", output("fc-match", "-f", "%{family} %{fontversion}", "DejaVu Sans"), "DejaVu Sans 155320")


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Toolchain check failed: {error}")
