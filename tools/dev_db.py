"""Manage the checkout's private PostgreSQL database and migrator test cluster."""

import argparse
import fcntl
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / ".casebaton"
OWNER = "casebaton_local"
MIGRATION_OWNER = "casebaton_migrator"
APP_USER = "casebaton_app"
DATABASE = "casebaton"
PORT = "5432"
POSTGRES_VERSION = "18.6"


def postgres_bin():
    override = os.environ.get("THEATRE_PG_BIN")
    if override:
        bin_dir = Path(override).resolve()
    else:
        bin_dir = Path(subprocess.check_output(
            ["pg_config", "--bindir"], text=True
        ).strip())
    version = subprocess.check_output([bin_dir / "postgres", "--version"], text=True).split()[2]
    if version != POSTGRES_VERSION:
        raise SystemExit(
            f"Use PostgreSQL {POSTGRES_VERSION}; found {version} in {bin_dir}. "
            "Set THEATRE_PG_BIN to the pinned installation's bin directory."
        )
    return bin_dir


def private_directory(path):
    path.mkdir(mode=0o700, exist_ok=True)
    info = path.lstat()
    if (not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid()
            or stat.S_IMODE(info.st_mode) != 0o700):
        raise SystemExit(f"Expected a private directory owned by this user at {path}")


class Cluster:
    def __init__(self, bin_dir, state, socket):
        self.bin_dir = bin_dir
        self.state = state
        self.socket = socket
        self.data = state / "data"
        self.log = state / "postgres.log"

    def environment(self, database, user=OWNER):
        environment = {key: value for key, value in os.environ.items() if not key.startswith("PG")}
        environment.update(PGHOST=str(self.socket), PGPORT=PORT, PGUSER=user, PGDATABASE=database)
        return environment

    def control(self, *args, **kwargs):
        return subprocess.run(
            [self.bin_dir / "pg_ctl", "-D", self.data, *args],
            env=self.environment("postgres"),
            **kwargs,
        )

    def running(self):
        if not self.data.exists():
            return False
        private_directory(self.data)
        status = self.control("status", stdout=subprocess.DEVNULL)
        if status.returncode not in (0, 3):
            raise SystemExit(f"Cannot inspect PostgreSQL in {self.data}")
        return status.returncode == 0

    def start(self):
        if self.running():
            return
        private_directory(self.socket)
        if not self.data.exists():
            with TemporaryDirectory(dir=self.state, prefix="init-") as tmp:
                temporary_data = Path(tmp) / "data"
                subprocess.run(
                    [
                        self.bin_dir / "initdb", "-D", temporary_data, "-U", OWNER,
                        "--auth-local=trust", "--auth-host=reject", "--encoding=UTF8", "--no-locale",
                    ],
                    check=True, env=self.environment("postgres"), stdout=subprocess.DEVNULL,
                )
                temporary_data.rename(self.data)

        started = self.control(
            "-l", self.log,
            "-o", f"-c listen_addresses= -c unix_socket_directories={self.socket}"
                  f" -c unix_socket_permissions=0700 -c port={PORT}",
            "-w", "start",
            stdout=subprocess.DEVNULL,
        )
        if started.returncode:
            raise SystemExit(f"PostgreSQL could not start. See {self.log}")

    def stop(self):
        if self.running():
            self.control("-m", "fast", "-w", "stop", check=True, stdout=subprocess.DEVNULL)

    def psql(self, database, *args, user=OWNER, **kwargs):
        return subprocess.run(
            [self.bin_dir / "psql", "-X", "-v", "ON_ERROR_STOP=1", *args],
            env=self.environment(database, user), check=True, **kwargs,
        )


def persistent(action, bin_dir):
    if action == "stop" and not STATE.exists():
        return
    private_directory(STATE)
    # Use a short socket path even in deeply nested worktrees.
    checkout = hashlib.sha256(os.fsencode(ROOT)).hexdigest()[:24]
    socket = Path("/tmp") / f"casebaton-{os.getuid()}-{checkout}"
    cluster = Cluster(bin_dir, STATE, socket)
    with (STATE / "postgres.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if action == "stop":
            cluster.stop()
            if socket.exists():
                private_directory(socket)
                socket.rmdir()
            return
        if action == "run":
            cluster.start()
            for role in (MIGRATION_OWNER, APP_USER):
                exists = cluster.psql(
                    "postgres", "-Atc", f"SELECT 1 FROM pg_roles WHERE rolname = '{role}'",
                    capture_output=True, text=True,
                ).stdout.strip()
                if not exists:
                    cluster.psql("postgres", "-qc", f"CREATE ROLE {role} LOGIN")
            found = cluster.psql(
                "postgres", "-Atc", f"SELECT 1 FROM pg_database WHERE datname = '{DATABASE}'",
                capture_output=True, text=True,
            ).stdout.strip()
            if not found:
                cluster.psql("postgres", "-qc", f"CREATE DATABASE {DATABASE} OWNER {MIGRATION_OWNER}")
            subprocess.run(
                [ROOT / "bin/casebaton-migrate", "up"],
                env=cluster.environment(DATABASE, MIGRATION_OWNER), check=True,
            )
            cluster.psql(DATABASE, "-q", "-v", f"runtime_role={APP_USER}", "-f", ROOT / "db/grant_runtime.sql",
                         user=MIGRATION_OWNER, stdout=subprocess.DEVNULL)
            print(f"Database {DATABASE} is ready. Open it with make sql.")
            return
        if not cluster.running():
            raise SystemExit("Start this checkout's database with make run.")
    cluster.psql(DATABASE, user=APP_USER if action == "app-sql" else MIGRATION_OWNER)


def test_migrator(bin_dir):
    with TemporaryDirectory(dir="/tmp", prefix="casebaton-migrator-test-") as tmp:
        state = Path(tmp)
        cluster = Cluster(bin_dir, state, state)
        try:
            cluster.start()
            environment = cluster.environment("postgres")
            environment["CASEBATON_MIGRATION_TEST"] = "1"
            subprocess.run(["go", "test", "-mod=readonly", "-count=1", "./..."],
                           cwd=ROOT, check=True, env=environment)
        finally:
            cluster.stop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("run", "sql", "app-sql", "stop", "test-migrator"))
    action = parser.parse_args().action
    bin_dir = postgres_bin()
    if action == "test-migrator":
        test_migrator(bin_dir)
    else:
        persistent(action, bin_dir)


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.CalledProcessError) as error:
        print(f"dev_db: {error}", file=sys.stderr)
        raise SystemExit(1)
