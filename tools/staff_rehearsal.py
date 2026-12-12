"""Prepare synthetic staff accounts and theatre lists for the local browser rehearsal."""

import argparse
import csv
from datetime import UTC, datetime, timedelta
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

from dev_db import APP_USER, MIGRATION_OWNER, ROOT, STATE, local_cluster, postgres_bin, private_directory

DATABASE = "casebaton_rehearsal"
# One sign-in per workspace role. db/rehearsal_roles.sql creates the staff rows.
ACCOUNTS = ("clerk", "liaison", "booker", "supervisor", "manager", "surgeon", "anaesthetist",
            "pharmacy", "finance", "admin")
FACILITY = "00000000-0000-4000-8000-000000000001"


def prepare(cluster, *, workspace_minutes=None):
    # Keep the sample records in a different database from an engineer's own work.
    found = cluster.psql("postgres", "-Atqc",
                         "SELECT 1 FROM pg_database WHERE datname='casebaton_rehearsal'",
                         capture_output=True, text=True).stdout
    if not found:
        cluster.psql("postgres", "-qc", f"CREATE DATABASE {DATABASE} OWNER {MIGRATION_OWNER}")
    subprocess.run([ROOT / "bin/casebaton-migrate", "up"],
                   env=cluster.environment(DATABASE, MIGRATION_OWNER), check=True)
    cluster.psql(DATABASE, "-q", "-v", f"runtime_role={APP_USER}", "-f", ROOT / "db/grant_runtime.sql",
                 user=MIGRATION_OWNER, stdout=subprocess.DEVNULL)
    # Seed the cases once. Add new fixture grants to older rehearsal databases too.
    seed = "BEGIN;\n"
    if workspace_minutes is not None:
        seed += f"SET LOCAL fixture.workspace_minutes = '{int(workspace_minutes)}';\n"
    seed += """SELECT to_regnamespace('fixture') IS NULL AS needs_seed \\gset
\\if :needs_seed
""" + (ROOT / "db/tests/fixture.sql").read_text() + (ROOT / "db/rehearsal.sql").read_text() + "\n\\endif\n"
    seed += (ROOT / "db/rehearsal_api_grants.sql").read_text() + "\n"
    seed += (ROOT / "db/rehearsal_roles.sql").read_text() + "\nCOMMIT;"
    cluster.psql(DATABASE, "-q", input=seed, text=True, stdout=subprocess.DEVNULL)


def write_accounts(path):
    # Keep the logins engineers already use. Write new passwords into a private file.
    data = json.loads(path.read_text()) if path.exists() else {}
    missing = set(ACCOUNTS) - data.keys()
    if not missing:
        return
    for name in sorted(missing):
        data[name] = secrets.token_urlsafe(20)
    with TemporaryDirectory(dir=path.parent, prefix=".accounts-") as temp:
        pending = Path(temp) / "accounts.json"
        fd = os.open(pending, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(data, f)
        os.replace(pending, path)


def write_samples(cluster, folder, first):
    # Revisions in a set share the same slot. Only the bad end time and new surgeon differ.
    query = f"""BEGIN; SET LOCAL app.facility='{FACILITY}';
        SELECT lower(slot),upper(slot) FROM casebaton.theatre_session WHERE session_ref='S11'; COMMIT;"""
    row = cluster.psql(DATABASE, "-qAtc", query, capture_output=True, text=True).stdout.strip()
    local = ZoneInfo("Africa/Johannesburg")
    start, end = [datetime.fromisoformat(value).astimezone(local) for value in row.split("|")]
    now = datetime.now(UTC).replace(microsecond=0)
    for step in range(3):
        revision = first + step
        dest = folder / f"revision-{revision}"
        dest.mkdir()
        roster = io.StringIO(newline="")
        writer = csv.writer(roster, lineterminator="\n")
        writer.writerow(["bookingId","caseId","patientIssuer","patientId","roomId","surgeonId",
                         "startsAt","endsAt","procedure","side","state"])
        finish = start if step == 1 else min(start + timedelta(minutes=40), end)
        writer.writerow(["B440","C731","H1","P4","R1","DR5" if step == 2 else "DR4",
                         start.isoformat(),finish.isoformat(),"CATARACT","left","booked"])
        raw = roster.getvalue().encode()
        (dest / "roster.csv").write_bytes(raw)
        manifest = {"schemaVersion": 1, "kind": "full", "facilityId": "F1", "source": "theatre",
                    "epoch": "E1", "sessionId": "S11", "fileId": f"S11-{revision}", "revision": revision,
                    "windowStart": start.isoformat(), "windowEnd": end.isoformat(),
                    "extractedAt": (now - timedelta(minutes=2-step)).isoformat(),
                    "rowCount": 1, "sha256": hashlib.sha256(raw).hexdigest()}
        (dest / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


def default_journal():
    base = Path(os.environ.get("XDG_STATE_HOME") or (Path.home() / ".local/state"))
    key = hashlib.sha256(str(ROOT.resolve()).encode()).hexdigest()[:12]
    journal = (base / "casebaton-rehearsal-journal" / key).resolve()
    if journal.is_relative_to(STATE.resolve()):
        raise ValueError("Keep the booking journal outside the checkout's database state.")
    journal.parent.mkdir(parents=True, exist_ok=True)
    private_directory(journal)
    gen = journal / "generation"
    if not gen.exists():
        fd = os.open(gen, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write("1\n")
    return journal


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("serve","accounts","samples"))
    args = parser.parse_args()
    cluster = local_cluster(postgres_bin())
    if not cluster.running():
        raise SystemExit("Start the private database with make run.")
    private_directory(STATE)
    accounts = STATE / "staff-accounts.json"
    samples = STATE / "staff-lists"
    with (STATE / "staff-setup.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        prepare(cluster)
        write_accounts(accounts)
        private_directory(samples)
        used = sorted(int(p.name[9:]) for p in samples.glob("revision-*") if p.name[9:].isdigit())
        if not used or args.action == "samples":
            write_samples(cluster, samples, max(used, default=6) + 1)
    if args.action == "accounts":
        for name, password in json.loads(accounts.read_text()).items():
            print(f"{name}  {password}")
        return
    print(f"Upload files are in {samples}", flush=True)
    if args.action == "serve":
        # Replace this process so Ctrl+C reaches the web server and its worker.
        exe = str(ROOT / "bin/casebaton-staff")
        port = os.environ.get("STAFF_PORT", "8090")
        # Staff email lands here as .eml files instead of leaving the machine.
        mail = STATE / "mail"
        private_directory(mail)
        print(f"Staff email is written to {mail}", flush=True)
        command = [exe, "-accounts", str(accounts), "-listen", f"127.0.0.1:{port}", "-mail-dir", str(mail)]
        if value := os.environ.get("CASEBATON_BOOKING_JOURNAL"):
            journal = Path(value).resolve(strict=True)
            if journal.is_relative_to(STATE.resolve()):
                raise ValueError("Keep the booking journal outside the checkout's database state.")
        else:
            journal = default_journal()
        print(f"Booking effect journal is in {journal}", flush=True)
        command.extend(["-booking-journal", str(journal)])
        os.execve(exe, command, cluster.environment(DATABASE, APP_USER))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Cannot prepare staff rehearsal: {error}")
